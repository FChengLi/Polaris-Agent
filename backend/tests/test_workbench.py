import asyncio
import shutil
import sys
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from kore_next import engines
from kore_next.agent import ProcessFailure, ToolExecutor
from kore_next.application import Application, RpcFault
from kore_next.config import Settings
from kore_next.projects import Projects
from kore_next.sandbox import ProcessResult
from kore_next.server import Hub, create_app
from kore_next.workflows import Workflow, validate
from kore_next.workspace import read


@pytest.fixture
async def projects(tmp_path):
    app = Application(Settings(data_dir=tmp_path / "data", workspace_dir=tmp_path / "测试 项目", api_key=""))
    registry = Projects(app, Hub)
    await app.start()
    try:
        yield registry
    finally:
        await registry.close()
        await app.close()


def test_rpc_origin_and_project(tmp_path):
    app = Application(Settings(data_dir=tmp_path / "data", workspace_dir=tmp_path / "foo"))
    with TestClient(create_app(app)) as client:
        with pytest.raises(WebSocketDisconnect), client.websocket_connect("/rpc", headers={"origin": "https://invalid.example"}):
            pass
        with pytest.raises(WebSocketDisconnect), client.websocket_connect("/rpc?project=unknown"):
            pass
        with client.websocket_connect("/rpc", headers={"origin": "http://127.0.0.1:5173"}) as ws:
            ws.send_json({"id": 1, "jsonrpc": "2.0", "method": "project.list"})
            assert ws.receive_json()["result"]["current"] == "default"


async def test_isolation(projects, tmp_path):
    path = tmp_path / "中文 项目"
    path.mkdir()
    item = await projects.add(str(path))
    assert item == await projects.add(str(path / "."))
    pid = item["id"]
    a, b = await asyncio.gather(projects.get(pid), projects.get(pid))
    assert a is b and a.db is not projects.root.db
    assert a.model_db is projects.root.db
    await a.conversation_create({"title": "Private"})
    assert not (await projects.root.conversation_list({}))["conversations"]
    assert projects.hubs["default"] is not projects.hubs[pid]
    with pytest.raises(ValueError):
        await projects.add(str(tmp_path / "data"))


@pytest.mark.parametrize("name", ["../x", "a/../x", "C:/test", "a:secret", "//server/share", ".Git/a", ".ENV.local", "NUL", "file.key", "a. "])
async def test_path_guard(projects, name):
    with pytest.raises(ValueError):
        projects.root.workspace.path(name)


async def test_rollback_conflict_and_binary(projects):
    ws = projects.root.workspace
    path = ws.path("中文.txt")
    path.write_bytes(b"one\r\n")
    await ws.write(path.name, read(path), b"two\n", "r", "c")
    item = (await ws.history())["changes"][0]
    assert "+two" in (await ws.change(item["id"]))["diff"]
    path.write_bytes(b"other edit")
    with pytest.raises(ValueError):
        await ws.change(item["id"], True)
    assert read(path) == b"other edit"
    path.write_bytes(b"two\n")
    await ws.change(item["id"], True)
    assert read(path) == b"one\r\n"
    path.write_bytes(b"\0\0")
    with pytest.raises(ValueError):
        read(path)


async def test_tools_approval_conflict_and_exit_code(projects):
    app = projects.root
    path = app.workspace.path("a.txt")

    async def approve(*args):
        path.write_bytes(b"edited during approval")
        return True

    tools = ToolExecutor(app.settings, approve, None, None, app.mcp_manager, app.computer, app)
    tools.activated_tools.update({"write_file", "shell"})
    with pytest.raises(ValueError):
        await tools.execute("run", "write_file", {"path": path.name, "content": "overwrite"}, "call", mode="normal")
    assert path.read_bytes() == b"edited during approval"
    assert not (await app.workspace.history())["changes"]

    async def failed(*args, **kwargs):
        return ProcessResult(42, "stdout", "stderr")
    tools.sandbox.run = failed
    with pytest.raises(ProcessFailure) as exc:
        await tools.execute("run", "shell", {"command": "test"}, "call", mode="normal")
    assert exc.value.code == 42 and "stderr" in exc.value.output


async def test_plain_folder_and_creation(projects):
    ws = projects.root.workspace
    assert (await ws.verify())["status"] == "skipped"
    await ws.write("new.json", None, b"{", "run", "call")
    assert (await ws.verify())["status"] == "failed"
    await ws.change((await ws.history())["changes"][0]["id"], True)
    assert not ws.path("new.json").exists()


async def repo(ws):
    if not shutil.which("git"):
        pytest.skip("Git unavailable")
    await ws.git("init")
    ws.path("测试 a.py").write_bytes(b"v = 1\n")
    await ws.git("add", ".")
    assert not (await ws.status())["head"]
    await ws.git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "base")


async def test_git_diff_fork_and_verification(projects):
    ws = projects.root.workspace
    await repo(ws)
    path = ws.path("测试 a.py")
    path.write_bytes(b"v = 2\n")
    await ws.git("add", ".")
    path.write_bytes(b"v = 3\n")
    ws.path("check.json").write_bytes(b"{")
    diff = (await ws.diff(path.name))["diff"]
    assert "+v = 2" in diff and "+v = 3" in diff
    assert (await ws.verify())["status"] == "failed"
    item = await projects.fork(projects.root)
    assert (Path(item["path"]) / path.name).read_text(encoding="utf8") == "v = 1\n"
    assert path.read_bytes() == b"v = 3\n"


async def test_workflow_gates_and_recovery(projects):
    flow = projects.flows["default"]
    steps = [{"id": "review", "kind": "gate"}, {"id": "check", "kind": "verify", "needs": ["review"]}]
    for bad in [[*steps, steps[0]], [steps[1]], [dict(steps[0], needs=["check"]), steps[1]]]:
        with pytest.raises(ValueError):
            validate(bad)
    await flow.control({"action": "start", "steps": steps})
    await flow.job
    assert flow.state["status"] == "waiting"
    await flow.control({"action": "continue"})
    await flow.job
    assert flow.state["status"] == "failed"
    projects.root.workspace.path("ok.json").write_bytes(b"{}")
    await flow.control({"action": "continue"})
    await flow.job
    assert flow.state["status"] == "done"
    flow.state["status"] = "running"
    flow.state["steps"][1]["state"] = "running"
    await flow.save()
    other = Workflow(projects, "default", projects.root)
    await other.load()
    assert other.state["status"] == "interrupted" and other.state["steps"][0]["state"] == "done"


async def test_parallel_and_cancel(projects, monkeypatch):
    flow = projects.flows["default"]
    await repo(projects.root.workspace)
    ready = asyncio.Event()
    paths = set()

    async def wait_for_cancel(target, step, prompt):
        paths.add(target.workspace.root)
        if len(paths) == 2:
            ready.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(flow, "agent", wait_for_cancel)
    steps = [{"id": str(i), "kind": "agent", "prompt": "check", "isolated": True} for i in range(3)]
    await flow.control({"action": "start", "steps": steps})
    await asyncio.wait_for(ready.wait(), 12)
    with pytest.raises(ValueError):
        await flow.control({"action": "start", "steps": steps})
    await flow.control({"action": "cancel"})
    assert flow.state["status"] == "cancelled"
    assert len(paths) == 2 and projects.root.workspace.root not in paths


async def test_single_repair(projects, monkeypatch):
    flow = projects.flows["default"]
    projects.root.workspace.path("broken.json").write_bytes(b"{")
    calls = []

    async def repair(target, step, prompt):
        calls.append(prompt)
    monkeypatch.setattr(flow, "agent", repair)
    await flow.control({"action": "start", "steps": [{"kind": "verify", "id": "one"}]})
    await flow.job
    await flow.control({"action": "repair"})
    await flow.job
    with pytest.raises(ValueError):
        await flow.control({"action": "repair"})
    assert len(calls) == 1 and "broken.json" in calls[0]


async def test_external_consent_and_cleanup(projects, monkeypatch):
    app = projects.root
    cid = (await app.conversation_create({}))["conversation"]["id"]
    await app._add_message(cid, {"role": "tool", "content": "private-output"})
    args = {"conversation_id": cid, "content": "hello", "engine": "codex"}
    script = """import sys,json
assert 'private-output' not in sys.stdin.read()
print(json.dumps({'type':'item.completed','item':{'type':'agent_message','text':'reply'}}))
print(json.dumps({'type':'turn.completed','usage':{'input_tokens':12}}))
"""
    monkeypatch.setattr(engines, "command", lambda _: [sys.executable, "-c", script])
    with pytest.raises(RpcFault):
        await app.conversation_send(args)
    reply = await app.conversation_send({**args, "handoff": True})
    assert reply["content"] == "reply" and reply["run"]["source"] == "engine:codex"
    assert reply["result"]["usage"]["total_tokens"] == 12
    monkeypatch.setattr(engines, "command", lambda _: [sys.executable, "-c", "raise SystemExit(1)"])
    with pytest.raises(RpcFault):
        await app.conversation_send({**args, "handoff": True})


async def test_acp_permission_denied(monkeypatch):
    script = """import json,sys
def send(d): print(json.dumps(d),flush=True)
for line in sys.stdin:
 msg=json.loads(line)
 if msg['id']==3:
  send({'id':4,'method':'session/request_permission'})
  assert json.loads(input())['result']['outcome']['outcome']=='cancelled'
  send({'method':'session/update','params':{'update':{'sessionUpdate':'agent_message_chunk','content':{'type':'text','text':'hello'}}}})
  send({'id':3,'result':{'stopReason':'end_turn'}})
  break
 send({'id':msg['id'],'result':{'protocolVersion':1,'sessionId':'sample'}})
"""
    monkeypatch.setattr(engines, "command", lambda _: [sys.executable, "-c", script])
    text, _ = await engines.run_engine("acp", "hello", lambda _: asyncio.sleep(0))
    assert text == "hello"


async def test_mobile_scoped_once(projects):
    app = projects.root
    pending = asyncio.create_task(app._request_approval("run", "call", {"tool_name": "write_file"}, "confirm"))
    async with asyncio.timeout(5):
        while not app.approval_waiters:
            await asyncio.sleep(0.02)
    aid = next(iter(app.approval_waiters))
    link = await projects.mobile.start(app, aid)
    url, token = link["url"].split("#")
    async with httpx.AsyncClient(base_url=url, trust_env=False) as client:
        headers = {"Authorization": "Bearer " + token}
        assert (await client.post("allow")).status_code == 403
        assert (await client.post("rpc", headers=headers)).status_code == 403
        assert (await client.post("view", headers=headers)).json()["tool_name"] == "write_file"
        assert (await client.post("deny", headers=headers)).status_code == 200
        assert not await pending
        assert (await client.post("allow", headers=headers)).status_code == 403


def test_optional_windows_shell_is_readonly(tmp_path, monkeypatch):
    from kore_next.sandbox import SandboxSupervisor

    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setenv("POLARIS_DOCKER_IMAGE", "local/python:3.12")
    monkeypatch.setattr(shutil, "which", lambda _: "docker.exe")
    supervisor = SandboxSupervisor(tmp_path)
    image = supervisor.docker_image()
    assert image == "local/python:3.12"
    cmd = supervisor.docker_command(image, "test", "python", ["--version"])
    assert cmd[-3:] == ["python", image, "--version"]
    assert {"--pull=never", "--network=none", "--cap-drop=ALL", "--read-only"}.issubset(cmd)
    assert cmd[cmd.index("--mount") + 1].endswith(",target=/workspace,readonly")
    monkeypatch.setenv("POLARIS_DOCKER_IMAGE", "--bad")
    assert supervisor.docker_image() is None


async def test_claude_text_and_error(monkeypatch):
    script = """import sys,json
sys.stdin.read()
print(json.dumps({'type':'result','result':'ok'}))
"""
    monkeypatch.setattr(engines, "command", lambda _: [sys.executable, "-c", script])
    text, _ = await engines.run_engine("claude", "hello", lambda _: asyncio.sleep(0))
    assert text == "ok"
    script = "print('invalid')"
    with pytest.raises(ValueError):
        await engines.run_engine("claude", "hello", lambda _: asyncio.sleep(0))
