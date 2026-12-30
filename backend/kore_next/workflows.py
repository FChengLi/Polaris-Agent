"""One durable graph per project. Never silently replay an interrupted step."""
from __future__ import annotations

import asyncio
import copy
import graphlib
import uuid

from .workspace import stamp


def validate(steps):
    if not isinstance(steps, list) or not 1 <= len(steps) <= 16:
        raise ValueError("流程需要 1 至 16 个步骤")
    graph = {}
    clean = []
    for step in steps:
        if not isinstance(step, dict):
            raise ValueError("步骤格式错误")
        key, kind, deps = step.get("id"), step.get("kind"), step.get("needs", [])
        if not isinstance(key, str) or not key.strip() or key in graph or len(key) > 60 or kind not in ("agent", "verify", "gate"):
            raise ValueError("步骤标识重复或类型错误")
        if not isinstance(deps, list) or not all(isinstance(i, str) for i in deps):
            raise ValueError("依赖格式错误")
        prompt = step.get("prompt", "")
        if kind == "agent" and (not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 8000):
            raise ValueError("请填写任务内容，最多 8000 字")
        graph[key] = deps
        clean.append({"id": key, "kind": kind, "needs": deps, "prompt": prompt if kind == "agent" else "",
                      "isolated": kind == "agent" and step.get("isolated") is True, "state": "pending"})
    if any(d not in graph for deps in graph.values() for d in deps):
        raise ValueError("依赖步骤不存在")
    graphlib.TopologicalSorter(graph).prepare()
    return clean


class Workflow:
    def __init__(self, projects, pid, app):
        self.projects, self.pid, self.app = projects, pid, app
        self.lock = asyncio.Lock()
        self.job = None
        self.state = {}

    async def load(self):
        self.state = await self.app.db.get_json("workflow", {})
        if self.state.get("status") == "running":
            await self.stop("interrupted")

    async def save(self):
        self.state["updated"] = stamp()
        await self.app.db.set_json("workflow", self.state)

    async def stop(self, status):
        self.state["status"] = status
        for step in self.state["steps"]:
            if step["state"] == "running":
                step["state"] = "interrupted"
        await self.save()

    async def close(self):
        if self.job and not self.job.done():
            self.job.cancel()
            await asyncio.gather(self.job, return_exceptions=True)
            if self.state["status"] == "running":
                await self.stop("interrupted")

    async def control(self, params):
        async with self.lock:
            action = params.get("action")
            status = self.state.get("status")
            if action == "cancel" and status in ("running", "waiting"):
                await self.close()
                await self.stop("cancelled")
                return self.state
            if self.job and not self.job.done():
                raise ValueError("流程正在运行")
            if action == "start" and status not in ("running", "waiting"):
                steps = validate(params.get("steps"))
                if any(s["isolated"] for s in steps) and not (await self.app.workspace.status()).get("head"):
                    raise ValueError("并行隔离任务需要已有提交的 Git 仓库")
                self.state = {"id": uuid.uuid4().hex, "steps": steps}
            elif action == "continue" and status in ("waiting", "failed", "interrupted", "cancelled"):
                for step in self.state["steps"]:
                    if step["state"] == "waiting":
                        step["state"] = "done"
                    if step["state"] in ("failed", "interrupted"):
                        step["state"] = "pending"
            elif action == "repair" and status == "failed":
                step = next((s for s in self.state["steps"] if s["state"] == "failed" and s["kind"] == "verify"), None)
                if not step or step.get("repair"):
                    raise ValueError("本步骤已尝试过修复，或没有可修复的检查")
                step.update(repair=True, state="pending")
            else:
                raise ValueError("当前状态不支持此操作")
            self.state["status"] = "running"
            await self.save()
            self.job = asyncio.create_task(self.drive())
            return copy.deepcopy(self.state)

    async def agent(self, target, step, prompt):
        row = (await target.conversation_create({"title": step["id"]}))["conversation"]
        step["conversation"] = row["id"]
        await self.save()
        response = await target.conversation_send({"conversation_id": row["id"], "content": prompt})
        text = response["content"] or ""
        if not text.strip() or text.startswith("模型尚未配置"):
            raise ValueError("未获得模型回复，请检查设置")
        return text[:2000]

    async def execute(self, step, deps):
        step["state"] = "running"
        await self.save()
        try:
            if step["isolated"] and not step.get("project"):
                step["project"] = (await self.projects.fork(self.app))["id"]
            if step["kind"] == "verify" and len(deps) == 1:
                step["project"] = deps[0].get("project", self.pid)
            target = await self.projects.get(step.get("project", self.pid))
            if step["kind"] == "agent":
                context = "\n".join(d["id"] + " · " + d.get("result", "") for d in deps)
                text = await self.agent(target, step, step["prompt"] + ("\n上游结果\n" + context[:8000] if context else ""))
            else:
                if step.get("repair") and not step.get("attempted"):
                    step["attempted"] = True
                    await self.agent(target, step, "根据检查结果修复。仅修改相关文件。\n" + step.get("result", ""))
                report = await target.workspace.verify()
                if report["status"] != "passed":
                    raise ValueError("\n".join(c["name"] + " " + c.get("detail", "") for c in report["checks"] if not c["ok"])
                                     or "没有可执行的检查")
                text = f'{len(report["checks"])} 项检查通过'
            step.update(state="done", result=text)
        except Exception as exc:
            info = getattr(exc, "data", None)
            message = info.get("message") if isinstance(info, dict) else None
            step.update(state="failed", result=str(message or exc)[:2000])
        await self.save()

    async def drive(self):
        steps = {s["id"]: s for s in self.state["steps"]}
        try:
            while True:
                ready = [s for s in steps.values() if s["state"] == "pending" and all(steps[k]["state"] == "done" for k in s["needs"])]
                if any(s["state"] == "failed" for s in steps.values()):
                    return await self.stop("failed")
                if not ready:
                    return await self.stop("done")
                if ready[0]["kind"] == "gate":
                    ready[0]["state"] = "waiting"
                    return await self.stop("waiting")
                batch = [s for s in ready if s["isolated"]][:2] if ready[0]["isolated"] else ready[:1]
                async with asyncio.TaskGroup() as group:
                    for step in batch:
                        group.create_task(self.execute(step, [steps[k] for k in step["needs"]]))
        except asyncio.CancelledError:
            await self.stop("interrupted")
            raise
        except Exception:
            await self.stop("failed")
