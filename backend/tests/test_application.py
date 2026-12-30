from __future__ import annotations

import asyncio
from copy import deepcopy

import pytest

from kore_next.agent import ModelReply
from kore_next.application import Application, RpcFault
from kore_next.config import Settings
from kore_next.util import dumps, now


@pytest.fixture
async def app(tmp_path, monkeypatch):
    for name in (
        "KORENEXT_API_KEY",
        "KORENEXT_OPENAI_API_KEY",
        "KORENEXT_QWEN_API_KEY",
        "KORENEXT_DEEPSEEK_API_KEY",
        "KORENEXT_ANTHROPIC_API_KEY",
    ):
        monkeypatch.delenv(name, raising=False)
    settings = Settings(data_dir=tmp_path / "data", workspace_dir=tmp_path / "workspace", user_skills_dir=tmp_path / "user-skills", api_key="")
    application = Application(settings)
    await application.start()
    yield application
    await application.close()


async def test_search_title_or_message_before_limit(app):
    first = (await app.conversation_create({"title": "Budget"}))["conversation"]["id"]
    await app._add_message(first, {"role": "user", "content": "雪 20%_off"})
    await app.conversation_create({"title": "Other"})
    for term in ("budget", "雪", "%_"):
        found = (await app.conversation_list({"query": term, "limit": 1}))["conversations"]
        assert [(row["id"], row["message_count"]) for row in found] == [(first, 1)]
    assert (await app.conversation_list({"query": "_x"}))["conversations"] == []


async def test_task_tools_respect_conversation_and_plan_decision(app):
    run = await app._new_run("a", "plan", "plan")
    plan = await app._create_plan_task(run, "1、整理文件\n10. 核对数量")
    assert [step["title"] for step in plan["steps"]] == ["整理文件", "核对数量"]
    await app.task_service.create(title="B", goal="other", conversation_id="b")
    await app.task_service.create(title="A", goal="active", conversation_id="a")
    args = {"run_id": run["id"], "mode": "normal"}
    result = await app.tool_call("task_list", {"limit": 1, "status": "pending"}, **args)
    assert result["tasks"] == [plan]
    with pytest.raises(ValueError, match="user decision"):
        await app.tool_call("task_update", {"task_id": plan["id"], "status": "active"}, **args)
    for owner in ("b", None):
        other = await app._new_run(owner, "other", "normal")
        args["run_id"] = other["id"]
        assert (await app.tool_call("task_list", {"status": "pending"}, **args))["count"] == 0
        for name in ("task_get", "task_update"):
            with pytest.raises(ValueError, match="task not found"):
                await app.tool_call(name, {"task_id": plan["id"]}, **args)
    decisions = await asyncio.gather(
        app.task_plan_accept({"task_id": plan["id"]}), app.task_plan_reject({"task_id": plan["id"]}), return_exceptions=True,
    )
    assert sum(isinstance(item, RpcFault) for item in decisions) == 1


async def test_approval_is_durable_before_registration_and_early_decisions_are_observed(app, monkeypatch):
    execute = app.db.execute
    events = []

    async def capture(method, params):
        events.append(method)

    async def resolve_during_insert(sql, args=()):
        if not sql.startswith("INSERT INTO approvals"):
            return await execute(sql, args)
        assert args[0] not in app.approval_waiters
        await execute(sql, args)
        await app.approval_approve({"approval_id": args[0]})

    monkeypatch.setattr(app, "broadcast", capture)
    monkeypatch.setattr(app.db, "execute", resolve_during_insert)
    run = await app._new_run("a", "write", "normal")
    decision = await asyncio.wait_for(app._request_approval(run["id"], "call", {"tool_name": "write_file"}, "test"), 5)
    assert decision is True
    assert "approval.required" not in events
    assert not app.approval_waiters


async def test_parallel_approval_windows_create_one_rule(app):
    app.permission_rules.signing_key = b"test-only"
    for cid in ("a", "b"):
        approval = {"id": cid, "conversation_id": cid, "run_id": "r" + cid, "status": "pending", "tool_name": "test"}
        approval["ui_scope"] = "desktop" if cid == "a" else "sandbox"
        await app.db.execute("INSERT INTO approvals VALUES(?,?,?,?)", (cid, dumps(approval), "pending", now()))
    filters = {"conversation_id": "a", "status": "pending", "limit": 1}
    assert (await app.approval_list(filters))["approvals"][0]["id"] == "a"
    assert (await app.approval_list({**filters, "run_id": "rb"}))["approvals"] == []
    assert (await app.approval_list({"ui_scope": "desktop", "limit": 1}))["approvals"][0]["id"] == "a"
    params = {"approval_id": "a", "scope": "conversation"}
    results = await asyncio.gather(app.approval_approve(params), app.approval_deny(params), return_exceptions=True)
    assert sum(isinstance(item, RpcFault) for item in results) == 1
    rules = await app.db.fetchall("SELECT scope_id,effect FROM permission_rules")
    assert len(rules) == 1 and rules[0]["scope_id"] == "a"
    status = (await app.approval_get(params))["approval"]["status"]
    assert rules[0]["effect"] == ("allow" if status == "approved" else "deny")


async def test_simultaneous_events_keep_a_unique_sequence(app):
    run = await app._new_run("c", "events", "normal")
    events = await asyncio.gather(*(app._event(run, "tool_result", step=n) for n in range(8)))
    assert sorted(event["sequence"] for event in events) == list(range(1, 9))
    assert (await app.run_list({"conversation_id": "c"}))["runs"][0]["is_active"] is False


async def test_interrupt_closes_approval_and_only_locks_its_own_conversation(app, monkeypatch):
    ready = asyncio.Event()
    statuses = []

    async def capture(method, params):
        if method == "approval.required":
            ready.set()
        if method == "run.status":
            statuses.append(params)

    async def complete(_model, messages, *_args, **_kwargs):
        if messages[-1]["content"] == "wait":
            await app._request_approval(statuses[0]["run_id"], "call", {"tool_name": "write_file"}, "test")
        return ModelReply(content="ok", reasoning=None, tool_calls=[], usage={})

    async def skip(*_args):
        pass

    monkeypatch.setattr(app, "broadcast", capture)
    monkeypatch.setattr(app, "_post_run", skip)
    monkeypatch.setattr("kore_next.application.ModelClient.complete", complete)
    a, b = [(await app.conversation_create({}))["conversation"]["id"] for _ in range(2)]
    request = {"conversation_id": a, "content": "wait"}
    sending = asyncio.create_task(app.conversation_send(request))
    await asyncio.wait_for(ready.wait(), 5)
    assert (await app.run_list(request))["runs"][0]["is_active"] is True
    with pytest.raises(RpcFault, match="正在运行"):
        await app.conversation_send(request)
    with pytest.raises(RpcFault, match="正在运行"):
        await app.conversation_delete(request)
    assert (await app.conversation_send({"conversation_id": b, "content": "second"}))["content"] == "ok"
    run_id = statuses[0]["run_id"]
    result = await app.run_interrupt({"run_id": run_id})
    with pytest.raises(asyncio.CancelledError):
        await sending
    assert result["run"]["status"] == "interrupted"
    assert [s["status"] for s in statuses if s["conversation_id"] == a] == ["running", "interrupted"]
    assert not app.approval_waiters
    assert (await app.approval_list({"run_id": run_id}))["approvals"][0]["status"] == "cancelled"
    assert len((await app.conversation_get(request))["messages"]) == 1
    await app.conversation_delete(request)


def test_rpc_contract_contains_expected_methods(app):
    expected = {
        "approval.approve",
        "approval.deny",
        "approval.get",
        "approval.list",
        "artifact.get",
        "artifact.list",
        "automation.cancel",
        "automation.create",
        "automation.get",
        "automation.list",
        "automation.pause",
        "automation.resume",
        "computer.latest_observation",
        "computer.request_permission",
        "computer.status",
        "conversation.create",
        "conversation.delete",
        "conversation.get",
        "conversation.search",
        "conversation.list",
        "conversation.rename",
        "conversation.send",
        "extension.import.apply",
        "extension.import.preview",
        "extension.list",
        "mcp.add",
        "mcp.delete",
        "mcp.set_enabled",
        "memory.list",
        "memory.propose",
        "memory.revise",
        "memory.approve",
        "memory.quarantine",
        "memory.history",
        "wiki.list",
        "wiki.get",
        "wiki.propose",
        "wiki.approve",
        "wiki.quarantine",
        "wiki.history",
        "skill_candidate.review",
        "skill_candidate.quarantine",
        "skill.history",
        "skill.restore",
        "model_settings.get",
        "model_settings.test",
        "model_settings.update",
        "run.cancel",
        "run.get",
        "run.interrupt",
        "run.list",
        "run.recover",
        "skill.delete",
        "skill.install",
        "skill.set_enabled",
        "system.info",
        "system.restart",
        "task.get",
        "task.list",
        "task.plan_accept",
        "task.plan_reject",
        "task.spec_revise",
        "trace.get",
    }
    assert set(app.methods()) == expected


async def test_conversation_and_offline_run(app):
    conversation = (await app.conversation_create({}))["conversation"]
    response = await app.conversation_send({"conversation_id": conversation["id"], "content": "你好", "mode": "normal"})
    assert response["run"]["status"] == "completed"
    assert "模型尚未配置" in response["content"]
    detail = await app.conversation_get({"conversation_id": conversation["id"]})
    assert [message["role"] for message in detail["messages"]] == ["user", "assistant"]


async def test_first_message_sets_conversation_title_once(app):
    events = []

    async def capture(method, params):
        events.append((method, params))

    app.broadcast = capture
    conversation = (await app.conversation_create({}))["conversation"]
    cid = conversation["id"]
    assert conversation["title"] == "新对话"

    await app.conversation_send({"conversation_id": cid, "content": "  \n  帮我整理这个项目的运行方法和配置步骤  \n其他说明", "mode": "normal"})
    title = (await app.conversation_get({"conversation_id": cid}))["conversation"]["title"]
    assert title == "帮我整理这个项目的运行方法和配置步骤"
    assert ("conversation.updated", {"conversation_id": cid, "title": title}) in events

    await app.conversation_send({"conversation_id": cid, "content": "再补充测试命令", "mode": "normal"})
    assert (await app.conversation_get({"conversation_id": cid}))["conversation"]["title"] == title
    assert len([method for method, _ in events if method == "conversation.updated"]) == 1

    custom = (await app.conversation_create({"title": "我起的标题"}))["conversation"]
    await app.conversation_send({"conversation_id": custom["id"], "content": "不要覆盖标题", "mode": "normal"})
    assert (await app.conversation_get({"conversation_id": custom["id"]}))["conversation"]["title"] == "我起的标题"


async def test_session_search_finds_other_conversations_and_tracks_deletion(app):
    first = (await app.conversation_create({"title": "First"}))["conversation"]
    second = (await app.conversation_create({"title": "Second"}))["conversation"]
    await app._add_message(first["id"], {"role": "user", "content": "青色星球的季度报告"})
    await app._add_message(second["id"], {"role": "user", "content": "无关的消息"})
    result = await app.conversation_search({"query": "星球"})
    assert [(item["conversation_id"], item["title"]) for item in result["matches"]] == [(first["id"], "First")]
    assert len((await app.conversation_search({"query": "青色星球"}))["matches"]) == 1
    await app.conversation_delete({"conversation_id": first["id"]})
    assert (await app.conversation_search({"query": "星球"}))["matches"] == []


async def test_model_requests_are_durable_and_tool_activation_survives_checkpoint(app, monkeypatch):
    conversation = (await app.conversation_create({}))["conversation"]
    await app._add_message(conversation["id"], {"role": "user", "content": "Find memory tools"})
    run = await app._new_run(conversation["id"], "Find memory tools", "normal")
    calls = []

    async def fake_complete(_self, messages, extra_tools, base_tools, **_kwargs):
        calls.append((deepcopy(messages), [*base_tools, *extra_tools]))
        if len(calls) == 1:
            return ModelReply(content="", reasoning=None, tool_calls=[{
                "id": "find-tools", "name": "tool_catalog", "arguments": {"query": "memory"},
            }], usage={"input_tokens": 100, "output_tokens": 10, "total_tokens": 110})
        return ModelReply(content="Found tools", reasoning=None, tool_calls=[], usage={
            "input_tokens": 120, "output_tokens": 10, "total_tokens": 130,
        })

    async def no_post_run(*_args):
        return None

    monkeypatch.setattr("kore_next.application.ModelClient.complete", fake_complete)
    monkeypatch.setattr(app, "_post_run", no_post_run)
    await app._execute_run(run)
    checkpoint = await app.checkpoints.get(run["id"])
    assert "memory_read" in checkpoint["state"]["activated_tools"]
    assert "memory_read" in {tool["function"]["name"] for tool in calls[1][1]}
    trace = await app.trace_get({"run_id": run["id"], "include_model_requests": True})
    requests = [event for event in trace["events"] if event["type"] == "model_request"]
    assert len(requests) == 2
    assert requests[1]["request"]["messages"] == calls[1][0]


async def test_model_test_never_sends_saved_key_to_custom_endpoint(app, monkeypatch):
    async def unexpected_complete(*_args, **_kwargs):
        pytest.fail("custom endpoint received saved key")
    monkeypatch.setattr("kore_next.application.ModelClient.complete", unexpected_complete)
    monkeypatch.setattr(app.secrets, "get", lambda provider: "saved-secret")
    blocked = await app.model_settings_test({
        "provider": "qwen", "model": "qwen-test", "base_url": "https://api.example.invalid/v1",
    })
    assert blocked["success"] is False
    assert "官方 HTTPS" in blocked["error"]
    blocked_http = await app.model_settings_test({
        "provider": "qwen", "model": "qwen-test", "base_url": "http://dashscope.aliyuncs.com/compatible-mode/v1",
    })
    assert blocked_http["success"] is False


async def test_skill_scopes_are_isolated_and_project_name_wins(app):
    user = (await app.skill_install({"name": "report", "scope": "user", "description": "User", "instructions": "User instructions"}))["skill"]
    project = (await app.skill_install({
        "name": "report", "scope": "project", "description": "Project", "instructions": "Project instructions",
    }))["skill"]
    assert user["location"].startswith(str(app.settings.user_skills_dir))
    assert project["location"].startswith(str(app.settings.data_dir))
    catalog = app._skill_catalog(await app._skills())
    assert "report (project): Project" in catalog
    assert "report (user)" not in catalog
    conversation = (await app.conversation_create({}))['conversation']
    run = await app._new_run(conversation['id'], "Read", "normal")
    result = await app.tool_call("skill_read", {"name": "report"}, run_id=run["id"], mode="normal")
    assert "Project instructions" in result["content"]


async def test_trace_reports_each_model_call_once_and_keeps_auxiliary_usage(app):
    conversation = (await app.conversation_create({}))["conversation"]
    run = await app._new_run(conversation["id"], "Inspect usage", "normal")
    await app._event(run, "assistant_message", step=1, message={"role": "assistant", "content": "one"}, usage={
        "input_tokens": 100, "output_tokens": 20, "total_tokens": 120,
        "cached_input_tokens": 60, "uncached_input_tokens": 40, "cache_read_input_tokens": 60,
    })
    await app._event(run, "assistant_message", step=2, message={"role": "assistant", "content": "two"}, usage={
        "input_tokens": 80, "output_tokens": 10, "total_tokens": 90,
    })
    await app._event(run, "agent_completed", usage={"input_tokens": 180, "output_tokens": 30, "total_tokens": 210})
    await app._event(run, "auxiliary_model_completed", role="memory_reflection", usage={
        "input_tokens": 30, "output_tokens": 5, "total_tokens": 35,
    })
    report = await app.trace_get({"run_id": run["id"]})
    assert report["trace"]["total_tokens"] == 210
    assert report["usage_summary"]["main_agent"]["model_calls"] == 2
    assert report["usage_summary"]["main_agent"]["cached_input_tokens"] is None
    assert report["usage_summary"]["memory_reflection"]["total_tokens"] == 35
    assert report["usage_summary"]["provider_total"]["total_tokens"] == 245


async def test_recovered_run_budget_includes_inherited_usage_without_double_counting_model_usage(app):
    conversation = (await app.conversation_create({}))["conversation"]
    run = await app._new_run(conversation["id"], "Resume", "normal")
    await app._event(run, "run_recovered", step=3, inherited_usage={
        "input_tokens": 500, "output_tokens": 100, "total_tokens": 600,
    }, inherited_model_calls=2)
    await app._event(run, "assistant_message", step=3, usage={
        "input_tokens": 50, "output_tokens": 20, "total_tokens": 70,
    })
    report = await app.trace_get({"run_id": run["id"]})
    assert report["usage_summary"]["main_agent"]["total_tokens"] == 70
    assert report["usage_summary"]["budget"]["run_budget_chargeable_tokens"] == 670
    assert report["usage_summary"]["budget"]["run_budget_model_calls"] == 3


async def test_artifact_list_filters_run_before_limit(app):
    target = {"id": "target", "run_id": "older-run", "conversation_id": "conversation", "title": "Wanted"}
    await app.db.execute("INSERT INTO artifacts VALUES(?,?,?)", (target["id"], dumps(target), "2020-01-01T00:00:00Z"))
    for index in range(3):
        item = {"id": f"other-{index}", "run_id": "newer-run", "title": "Other"}
        await app.db.execute("INSERT INTO artifacts VALUES(?,?,?)", (item["id"], dumps(item), now()))
    result = await app.artifact_list({"run_id": "older-run", "limit": 1})
    assert [item["id"] for item in result["artifacts"]] == ["target"]


async def test_data_is_created_only_under_new_namespace(app, tmp_path):
    await app.conversation_create({})
    assert app.settings.database.is_file()
    assert ".koreagent-next" not in str(tmp_path) or app.settings.data_dir == tmp_path / "data"
    assert not (tmp_path / ".vesta").exists()


async def test_automation_lifecycle(app):
    item = (await app.automation_create({"title": "Daily", "prompt": "Summarize", "kind": "interval", "interval_seconds": 3600}))["automation"]
    assert item["status"] == "active"
    assert (await app.automation_pause({"automation_id": item["id"]}))["automation"]["status"] == "paused"
    assert (await app.automation_resume({"automation_id": item["id"]}))["automation"]["status"] == "active"
    assert (await app.automation_cancel({"automation_id": item["id"]}))["automation"]["status"] == "cancelled"


async def test_automation_occurrence_is_atomic_and_unique(app):
    item = (await app.automation_create({
        "title": "Once", "prompt": "Run once", "kind": "once", "run_at": "2020-01-01T00:00:00Z",
    }))["automation"]
    first = await app._claim_automation_occurrence(item["id"])
    assert first is not None
    assert await app._claim_automation_occurrence(item["id"]) is None
    assert (await app.automation_get({"automation_id": item["id"]}))["automation"]["status"] == "completed"
    messages = await app.db.fetchall("SELECT * FROM messages WHERE conversation_id=?", (first["conversation_id"],))
    occurrences = await app.db.fetchall("SELECT * FROM automation_occurrences WHERE automation_id=?", (item["id"],))
    assert len(messages) == len(occurrences) == 1
    assert occurrences[0]["run_id"] == first["id"]
    with pytest.raises(RpcFault, match="Cannot change automation"):
        await app.automation_resume({"automation_id": item["id"]})


async def test_automation_transaction_rolls_back_before_run_creation(app, monkeypatch):
    item = (await app.automation_create({
        "title": "Repeat", "prompt": "Run", "kind": "interval", "interval_seconds": 60,
    }))["automation"]
    item["next_run_at"] = "2020-01-01T00:00:00Z"
    await app.db.execute(
        "UPDATE automations SET data_json=?,next_run_at=? WHERE id=?",
        (dumps(item), item["next_run_at"], item["id"]),
    )
    original = app._next_schedule
    monkeypatch.setattr(app, "_next_schedule", lambda *_: (_ for _ in ()).throw(RuntimeError("injected crash")))
    with pytest.raises(RuntimeError, match="injected crash"):
        await app._claim_automation_occurrence(item["id"])
    assert await app.db.fetchall("SELECT * FROM runs WHERE source_id=?", (item["id"],)) == []
    assert await app.db.fetchall("SELECT * FROM automation_occurrences WHERE automation_id=?", (item["id"],)) == []
    monkeypatch.setattr(app, "_next_schedule", original)
    assert await app._claim_automation_occurrence(item["id"]) is not None


async def test_automation_restart_resumes_claimed_run_without_duplicate_occurrence(app, monkeypatch):
    app.automation_task.cancel()
    await asyncio.gather(app.automation_task, return_exceptions=True)
    item = (await app.automation_create({
        "title": "Restart once", "prompt": "Resume after crash", "kind": "once",
        "run_at": "2020-01-01T00:00:00Z",
    }))["automation"]
    claimed = await app._claim_automation_occurrence(item["id"])
    assert claimed is not None

    restarted = Application(app.settings)
    await restarted.db.initialize()
    executed = []

    async def record_run(run):
        executed.append(run["id"])

    monkeypatch.setattr(restarted, "_execute_run", record_run)
    await restarted._restore_automation_runs()
    await asyncio.sleep(0)
    assert executed == [claimed["id"]]
    assert await restarted._claim_automation_occurrence(item["id"]) is None
    assert len(await restarted.db.fetchall(
        "SELECT * FROM automation_occurrences WHERE automation_id=?", (item["id"],)
    )) == 1


async def test_automation_restart_interrupts_started_run_without_replay(app, monkeypatch):
    app.automation_task.cancel()
    await asyncio.gather(app.automation_task, return_exceptions=True)
    item = (await app.automation_create({
        "title": "Started once", "prompt": "Do not replay", "kind": "once",
        "run_at": "2020-01-01T00:00:00Z",
    }))["automation"]
    claimed = await app._claim_automation_occurrence(item["id"])
    assert claimed is not None
    await app.db.execute("UPDATE runs SET status='running' WHERE id=?", (claimed["id"],))
    restarted = Application(app.settings)
    await restarted.db.initialize()
    executed = []

    async def record_run(run):
        executed.append(run["id"])

    monkeypatch.setattr(restarted, "_execute_run", record_run)
    await restarted._restore_automation_runs()
    assert executed == []
    row = await restarted.db.fetchone("SELECT status,stop_reason FROM runs WHERE id=?", (claimed["id"],))
    assert (row["status"], row["stop_reason"]) == ("interrupted", "host_restart")
    assert await restarted._claim_automation_occurrence(item["id"]) is None


async def test_approval_is_single_use(app):
    waiter = asyncio.create_task(app._request_approval("run", "call", {"command": "echo hi"}, "test"))
    approvals = []
    for _ in range(50):
        approvals = (await app.approval_list({"status": "pending"}))["approvals"]
        if approvals:
            break
        await asyncio.sleep(0.01)
    approval = approvals[0]
    await app.approval_approve({"approval_id": approval["id"]})
    assert await waiter is True
    with pytest.raises(RpcFault) as error:
        await app.approval_deny({"approval_id": approval["id"]})
    assert error.value.code == -32001


async def test_skill_and_mcp_management(app):
    skill = (
        await app.skill_install(
            {
                "name": "writer",
                "description": "Writes",
                "instructions": "Write clearly",
                "scope": "project",
            }
        )
    )["skill"]
    assert skill["enabled"] is True
    disabled = (await app.skill_set_enabled({"name": "writer", "scope": "project", "enabled": False}))["skill"]
    assert disabled["enabled"] is False
    mcp = await app.mcp_add({"name": "files", "command": "node", "args": ["server.js"], "env": {}, "enabled": True})
    assert mcp["restart_required"] is True
    overview = await app.extension_list({})
    assert overview["skills"][0]["name"] == "writer"
    assert overview["mcp"]["servers"][0]["name"] == "files"


async def test_reviewed_wiki_and_memory_are_the_only_new_context_entries(app):
    checks = {key: True for key in ("relevance", "source", "applicability", "sensitive_information", "prompt_injection")}
    wiki = (await app.wiki_propose({
        "title": "API convention", "summary": "Use JSON-RPC", "content": "Host operations use JSON-RPC.",
        "source_type": "manual", "source_ref": "maintainer note", "applicability": "Host API",
    }))["entry"]
    memory = (await app.memory_propose({
        "title": "Language", "summary": "Chinese replies", "content": "Reply in Chinese.",
        "source_ref": "user preference", "applicability": "user",
    }))["memory"]
    assert await app.wiki_service.index() == ""
    assert await app.memory_service.index() == ""
    conversation = (await app.conversation_create({}))["conversation"]
    run = await app._new_run(conversation["id"], "Review knowledge", "normal")
    with pytest.raises(ValueError, match="not active"):
        await app.tool_call("wiki_read", {"entry_id": wiki["id"]}, run_id=run["id"], mode="normal")
    await app.wiki_approve({"entry_id": wiki["id"], "checks": checks})
    await app.memory_approve({"memory_id": memory["id"], "checks": checks})
    assert "API convention" in await app.wiki_service.index()
    assert "Language" in await app.memory_service.index()
    await app.wiki_quarantine({"entry_id": wiki["id"], "reason": "Outdated"})
    await app.memory_quarantine({"memory_id": memory["id"], "reason": "Wrong preference"})
    assert await app.wiki_service.index() == ""
    assert await app.memory_service.index() == ""


async def test_skill_versions_can_restore(app):
    first = (await app.skill_install({
        "name": "writer", "scope": "project", "description": "Write", "instructions": "Draft then verify the output.",
    }))["skill"]
    second = (await app.skill_install({
        "name": "writer", "scope": "project", "description": "Write", "instructions": "Draft, revise, then verify.",
    }))["skill"]
    assert (first["version"], second["version"]) == (1, 2)
    assert [version["version"] for version in (await app.skill_history({"name": "writer", "scope": "project"}))["versions"]] == [2, 1]
    restored = (await app.skill_restore({"name": "writer", "scope": "project", "version": 1}))["skill"]
    assert restored["version"] == 3
    conversation = (await app.conversation_create({}))["conversation"]
    run = await app._new_run(conversation["id"], "Read skill", "normal")
    assert "Draft then verify" in (await app.tool_call("skill_read", {"name": "writer"}, run_id=run["id"], mode="normal"))["content"]


async def test_quarantining_promoted_skill_disables_it(app):
    item = (await app.skill_install({
        "name": "writer", "scope": "project", "description": "Write", "instructions": "Draft and verify.",
    }))["skill"]
    candidate = {"id": "candidate-1", "status": "promoted", "promoted_skill": "writer", "name": "writer"}
    await app.db.execute(
        "INSERT INTO skill_candidates(id,status,data_json,created_at,updated_at) VALUES(?,?,?,?,?)",
        (candidate["id"], "promoted", dumps(candidate), now(), now()),
    )
    skills = await app._skills()
    skills[0]["candidate_id"] = candidate["id"]
    await app.db.set_json("skills", skills)
    await app.skill_candidate_quarantine({"candidate_id": candidate["id"], "reason": "Faulty steps"})
    updated = next(skill for skill in await app._skills() if skill["name"] == item["name"])
    assert updated["enabled"] is False
    with pytest.raises(RpcFault, match="Quarantined Skill cannot be enabled"):
        await app.skill_set_enabled({"name": "writer", "scope": "project", "enabled": True})


async def test_agent_memory_tools_cannot_expose_unreviewed_or_quarantined_content(app):
    checks = {key: True for key in ("relevance", "source", "applicability", "sensitive_information", "prompt_injection")}
    draft = (await app.memory_propose({
        "title": "Unreviewed", "summary": "Draft preference", "content": "Unverified draft content",
        "source_ref": "User note", "applicability": "user",
    }))["memory"]
    conversation = (await app.conversation_create({}))["conversation"]
    run = await app._new_run(conversation["id"], "Read memories", "normal")
    async def listed(arguments):
        return await app.tool_call("memory_list", arguments, run_id=run["id"], mode="normal")
    assert (await listed({}))["memories"] == []
    for status in ("candidates", "quarantined", "archived"):
        with pytest.raises(ValueError, match="Only active reviewed"):
            await listed({"status": status})
    with pytest.raises(ValueError, match="not active"):
        await app.tool_call("memory_read", {"memory_id": draft["id"]}, run_id=run["id"], mode="normal")
    await app.memory_approve({"memory_id": draft["id"], "checks": checks})
    assert [item["id"] for item in (await listed({}))["memories"]] == [draft["id"]]
    await app.memory_quarantine({"memory_id": draft["id"], "reason": "Incorrect"})
    assert (await listed({}))["memories"] == []


async def test_reinstalling_deleted_skill_keeps_version_history(app):
    params = {"name": "writer", "scope": "project", "description": "Write", "instructions": "Draft and verify."}
    await app.skill_install(params)
    await app.skill_delete({"name": "writer", "scope": "project"})
    reinstalled = (await app.skill_install({**params, "instructions": "Revise and verify."}))["skill"]
    assert reinstalled["version"] == 2
    assert [item["version"] for item in (await app.skill_history(params))["versions"]] == [2, 1]
    restored = (await app.skill_restore({**params, "version": 1}))["skill"]
    assert restored["version"] == 3


async def test_restored_learned_skill_keeps_quarantine_provenance(app):
    candidate = {
        "id": "learned-writer", "status": "approved", "name": "writer", "title": "Writer", "description": "Write",
        "instructions": "Draft and verify.", "action": {"kind": "create"},
    }
    await app.db.execute(
        "INSERT INTO skill_candidates(id,status,data_json,created_at,updated_at) VALUES(?,?,?,?,?)",
        (candidate["id"], candidate["status"], dumps(candidate), now(), now()),
    )
    params = {"name": "writer", "scope": "project", "description": "Write", "instructions": candidate["instructions"]}
    await app.skill_install({**params, "candidate_id": candidate["id"]})
    await app.skill_install({**params, "instructions": "Draft, revise, verify."})
    restored = (await app.skill_restore({**params, "version": 1}))["skill"]
    assert restored["candidate_id"] == candidate["id"]
    await app.skill_candidate_quarantine({"candidate_id": candidate["id"], "reason": "Faulty learned process"})
    assert (await app._skills())[0]["enabled"] is False
    with pytest.raises(RpcFault, match="Quarantined Skill version"):
        await app.skill_restore({**params, "version": 1})


async def test_human_memory_revision_retains_new_applicability(app):
    draft = (await app.memory_propose({
        "title": "Convention", "summary": "Naming", "content": "Use descriptive names.",
        "source_ref": "Maintainer note", "applicability": "backend",
    }))["memory"]
    revised = (await app.memory_revise({
        "memory_id": draft["id"], "title": draft["title"], "summary": draft["summary"], "content": draft["content"],
        "source_ref": "Revised maintainer note", "applicability": "frontend only",
    }))["memory"]
    assert revised["applicability"] == "frontend only"
    assert revised["status"] == "candidate"
