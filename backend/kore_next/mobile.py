"""Temporary, loopback-only approval surface, separate from the host RPC port."""
from __future__ import annotations

import asyncio
import secrets
import socket
from contextlib import nullcontext

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse

PAGE = """<!doctype html><html lang="zh"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Polaris-Agent · 单次审批</title>
<style>
body{background:#152132;color:#eff5ff;margin:0;padding:32px 22px;font:15px/1.6 system-ui,sans-serif}
main{max-width:480px;margin:auto}header{display:flex;color:#b5cdf1;gap:9px;align-items:center;font-weight:600}
svg{width:26px;height:26px;color:#88b6ff}h1{font-size:25px;line-height:1.3;margin:36px 0 8px}
small{color:#b6c4d8}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#1e2e43;
font:14px/1.8 system-ui;padding:16px;border-radius:12px;margin:22px 0}
footer{display:flex;gap:10px}button{flex:1;padding:14px;border-radius:10px;
border:1px solid #425573;color:#fff;background:transparent;font:600 15px system-ui}
#allow{background:#285edb;border-color:#285edb}button:disabled{opacity:.5}
</style><main><header><svg viewBox="0 0 28 28" fill="currentColor" aria-hidden="true">
<path d="M14 0 17 11 28 14 17 17 14 28 11 17 0 14 11 11Z"/></svg>Polaris-Agent</header>
<h1>单次操作审批</h1><small>请核对项目和完整参数。只对本次操作生效。</small>
<pre id="info" role="status">正在核对请求…</pre>
<footer><button disabled id="deny">拒绝</button><button disabled id="allow">允许一次</button></footer></main>
<script>
const key=location.hash.slice(1);history.replaceState(null,'','/');
const info=document.querySelector('#info'), buttons=document.querySelectorAll('button');
async function call(action){
 buttons.forEach(b=>b.disabled=true);
 try {
 const r=await fetch('/'+action,{method:'POST',headers:{Authorization:'Bearer '+key}});
 if(!r.ok)throw Error();
 const data=await r.json();
 info.textContent=data.message||[data.project+' · '+data.tool_name,data.reason,JSON.stringify(data.arguments,null,2)].join('\\n\\n');
 if(action==='view')buttons.forEach(b=>b.disabled=false)
 }catch{info.textContent='链接已失效或无法连接，请在电脑上核对。'}
}
buttons.forEach(b=>b.onclick=()=>call(b.id));call('view');
</script></html>"""


class Mobile:
    def __init__(self):
        self.token = None
        self.job = None
        self.lock = asyncio.Lock()

    async def close(self):
        self.token = None
        if self.job:
            self.server.should_exit = True
            await self.job
            self.job = None

    async def start(self, target, aid):
        async with self.lock:
            await self.close()
            approval = (await target.approval_get({"approval_id": aid}))["approval"]
            if approval["status"] != "pending" or aid not in target.approval_waiters:
                raise ValueError("审批已结束")
            self.token = secrets.token_urlsafe(32)
            self.until = asyncio.get_running_loop().time() + 300
            api = self.surface(target, aid)
            sock = socket.socket()
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
            config = uvicorn.Config(api, access_log=False, log_config=None, lifespan="off", proxy_headers=False)
            self.server = uvicorn.Server(config)
            self.server.capture_signals = nullcontext
            self.job = asyncio.create_task(self.serve(sock))
            try:
                async with asyncio.timeout(5):
                    while not self.server.started:
                        if self.job.done():
                            raise ValueError("审批服务启动失败")
                        await asyncio.sleep(0.01)
            except BaseException:
                await self.close()
                raise
            return {"url": f"http://127.0.0.1:{port}/#{self.token}", "port": port}

    async def serve(self, sock):
        async def expire():
            await asyncio.sleep(300)
            self.server.should_exit = True

        expiry = asyncio.create_task(expire())
        try:
            await self.server.serve(sockets=[sock])
        finally:
            self.token = None
            expiry.cancel()
            sock.close()

    def surface(self, target, aid):
        app = FastAPI(openapi_url=None, docs_url=None, redoc_url=None)
        token = self.token

        @app.get("/")
        async def page():
            return HTMLResponse(PAGE, headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
                                               "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; "
                                               "style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'"})

        @app.post("/{action}")
        async def decide(action: str, request: Request):
            if (not token or self.token != token or asyncio.get_running_loop().time() >= self.until
                    or not secrets.compare_digest(request.headers.get("authorization", "").encode(), ("Bearer " + token).encode())
                    or action not in ("allow", "deny", "view")):
                raise HTTPException(403)
            approval = (await target.approval_get({"approval_id": aid}))["approval"]
            if approval["status"] != "pending" or aid not in target.approval_waiters:
                raise HTTPException(410)
            if action == "view":
                return {"project": target.settings.workspace_dir.name,
                        **{k: approval.get(k) for k in ("tool_name", "reason", "arguments")}}
            self.token = None
            await target._resolve_approval(aid, action == "allow", scope="once")
            return {"message": "已允许一次" if action == "allow" else "已拒绝"}

        return app
