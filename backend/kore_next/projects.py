from __future__ import annotations

import asyncio
import uuid
from dataclasses import replace
from pathlib import Path

from . import engines
from .application import Application, RpcFault
from .mobile import Mobile
from .workflows import Workflow
from .workspace import read


class Projects:
    def __init__(self, root, make_hub):
        self.root = root
        self.make_hub = make_hub
        self.hubs = {"default": make_hub()}
        self.apps = {"default": root}
        self.flows = {"default": Workflow(self, "default", root)}
        self.mobile = Mobile()
        self.lock = asyncio.Lock()
        self.private = root.settings.data_dir.resolve()
        root.workspace.private = self.private
        root.broadcast = self.hubs["default"].broadcast

    async def listing(self):
        folder = self.root.settings.workspace_dir
        return [{"id": "default", "name": folder.name or "默认项目", "path": str(folder)},
                *await self.root.db.get_json("projects", [])]

    def local(self, raw):
        folder = Path(raw)
        if not folder.is_absolute() or str(folder).startswith(("\\\\", "//")):
            raise ValueError("请选择本机绝对目录")
        folder = folder.resolve(strict=True)
        if (not folder.is_dir() or folder == folder.parent or folder.is_relative_to(self.private)
                or self.private.is_relative_to(folder) or str(folder).startswith("\\\\")):
            raise ValueError("请选择独立项目文件夹，不能包含运行数据")
        return folder

    async def add(self, raw):
        folder = self.local(raw)
        async with self.lock:
            entries = await self.listing()
            for entry in entries:
                if Path(entry["path"]) == folder:
                    return entry
            item = {"id": uuid.uuid4().hex, "path": str(folder), "name": folder.name}
            await self.root.db.set_json("projects", [*entries[1:], item])
            return item

    async def fork(self, app):
        return await self.add(str(await app.workspace.worktree()))

    async def get(self, pid):
        async with self.lock:
            if pid in self.apps:
                return self.apps[pid]
            row = next((p for p in await self.listing() if p["id"] == pid), None)
            if row is None:
                raise ValueError("未知项目")
            path = self.local(row["path"])
            if path != Path(row["path"]):
                raise ValueError("项目路径已变化")
            settings = replace(self.root.settings, data_dir=self.private / "projects" / pid, workspace_dir=path, computer_enabled=False)
            app = Application(settings)
            app.model_db = self.root.db
            app.secrets = self.root.secrets
            app.workspace.private = self.private
            hub = self.make_hub()
            app.broadcast = hub.broadcast
            flow = Workflow(self, pid, app)
            await app.start()
            try:
                await flow.load()
            except BaseException:
                await app.close()
                raise
            self.apps[pid], self.hubs[pid], self.flows[pid] = app, hub, flow
            return app

    async def close(self):
        await self.mobile.close()
        for flow in list(self.flows.values()):
            await flow.close()
        for pid, app in self.apps.items():
            if pid != "default":
                await app.close()

    async def call(self, pid, method, params):
        target = self.apps[pid]
        ws = target.workspace
        flow = self.flows[pid]
        path = str(params.get("path", "."))
        try:
            match method:
                case "project.list":
                    return {"current": pid, "projects": await self.listing()}
                case "project.add":
                    return await self.add(path)
                case "project.fork":
                    return await self.fork(target)
                case "engine.list":
                    return engines.catalog()
                case "workspace.tree":
                    return await asyncio.to_thread(ws.tree, path)
                case "workspace.read":
                    content = read(ws.path(path))
                    if content is None:
                        raise ValueError("文件不存在")
                    return {"text": content.decode()}
                case "workspace.status":
                    return await ws.status()
                case "workspace.diff":
                    return await ws.diff(path)
                case "workspace.history":
                    return await ws.history()
                case "workspace.change" | "workspace.restore":
                    return await ws.change(str(params.get("id")), method == "workspace.restore")
                case "workspace.verify":
                    return await ws.verify()
                case "workspace.report":
                    return await target.db.get_json("verification", {})
                case "workflow.get":
                    return flow.state
                case "workflow.control":
                    return await flow.control(params)
                case "mobile.start":
                    return await self.mobile.start(target, str(params.get("id")))
                case "mobile.revoke":
                    await self.mobile.close()
                    return {}
                case _:
                    raise RpcFault(-32601, f"Method not found: {method}")
        except (ValueError, OSError) as exc:
            raise RpcFault(-32602, str(exc) or "操作超时") from exc
