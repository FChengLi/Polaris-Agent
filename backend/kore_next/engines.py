"""Opt-in, text-only handoff to locally installed CLI providers."""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

NAMES = {"codex": "Codex", "claude": "Claude Code", "opencode": "OpenCode", "acp": "ACP"}


def command(engine):
    if engine not in NAMES:
        raise ValueError("未知引擎")
    if engine == "acp":
        path = os.getenv("POLARIS_ACP_EXE", "")
        if not Path(path).is_absolute():
            return None
    else:
        path = engine + (".exe" if os.name == "nt" else "")
    exe = shutil.which(path)
    if not exe or (os.name == "nt" and not exe.lower().endswith(".exe")):
        return None
    flags = {
        "codex": ["exec", "--json", "--ephemeral", "--sandbox", "read-only",
                  "--ignore-user-config", "--skip-git-repo-check", "-"],
        "claude": ["-p", "--output-format", "stream-json", "--verbose", "--tools", "", "--no-session-persistence"],
        "opencode": ["acp"],
        "acp": [],
    }
    return [exe, *flags[engine]]


def catalog():
    return [{"id": key, "label": label, "installed": bool(command(key))} for key, label in NAMES.items()]


def handoff(history, task, mode):
    turns = [{"role": item["role"], "text": item["content"][:4000]}
             for item in history[:-1] if item["role"] in {"user", "assistant"} and item.get("content")
             and not item.get("tool_calls")]
    return json.dumps({"instruction": "Respond in text only. Do not run commands or modify files.",
                       "mode": mode, "task": str(task or "")[:3000], "history": turns[-4:],
                       "request": history[-1]["content"]}, ensure_ascii=False)


async def acp(proc, prompt, cwd, emit):
    async def send(payload):
        proc.stdin.write((json.dumps({"jsonrpc": "2.0", **payload}) + "\n").encode())
        await proc.stdin.drain()

    async def request(i, method, params):
        await send({"id": i, "method": method, "params": params})
        while raw := await proc.stdout.readline():
            msg = json.loads(raw)
            if "method" in msg and "id" in msg:
                if msg["method"] == "session/request_permission":
                    await send({"id": msg["id"], "result": {"outcome": {"outcome": "cancelled"}}})
                else:
                    await send({"id": msg["id"], "error": {"code": -32601, "message": "Unsupported"}})
            elif msg.get("method") == "session/update" and i == 3:
                update = msg["params"]["update"]
                if update.get("sessionUpdate") == "agent_message_chunk" and update["content"]["type"] == "text":
                    await emit(update["content"]["text"])
            elif msg.get("id") == i:
                if "error" in msg:
                    raise ValueError("ACP 请求失败 " + method)
                return msg["result"]
        raise ValueError("ACP 连接中断")

    init = await request(1, "initialize", {"protocolVersion": 1, "clientCapabilities": {}})
    if init.get("protocolVersion") != 1:
        raise ValueError("ACP 版本不兼容")
    session = await request(2, "session/new", {"cwd": cwd, "mcpServers": []})
    result = await request(3, "session/prompt", {"sessionId": session["sessionId"], "prompt": [{"type": "text", "text": prompt}]})
    if result.get("stopReason") != "end_turn":
        raise ValueError("ACP 未正常完成")


async def stream(proc, engine, prompt, emit):
    proc.stdin.write(prompt.encode())
    await proc.stdin.drain()
    proc.stdin.close()
    done = False
    usage = {}
    while raw := await proc.stdout.readline():
        event = json.loads(raw)
        kind = event.get("type")
        if kind in {"turn.failed", "error"} or event.get("is_error"):
            raise ValueError("外部引擎报告错误，请检查 CLI 登录与权限")
        if engine == "codex":
            if kind == "item.completed" and event["item"]["type"] == "agent_message":
                await emit(event["item"]["text"])
            if kind == "turn.completed":
                usage = event.get("usage") or {}
                done = True
        elif kind == "result":
            await emit(event["result"])
            usage = event.get("usage") or {}
            done = True
    if await proc.wait() or not done:
        raise ValueError("外部引擎异常退出，请检查版本、沙箱及登录状态")
    return usage


async def run_engine(engine, prompt, notify):
    argv = command(engine)
    if not argv:
        raise ValueError("引擎未安装")
    content = []
    size = 0

    async def emit(chunk):
        nonlocal size
        size += len(chunk)
        if size > 256000:
            raise ValueError("引擎输出超过限制")
        content.append(chunk)
        await notify(chunk)

    with tempfile.TemporaryDirectory(prefix="polaris-") as cwd:
        async with asyncio.timeout(300):
            proc = await asyncio.create_subprocess_exec(
                *argv, cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                env={k: v for k, v in os.environ.items() if not k.upper().startswith("KORENEXT_")},
                limit=2**20, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            try:
                if engine in {"opencode", "acp"}:
                    await acp(proc, prompt, cwd, emit)
                    usage = {}
                else:
                    usage = await stream(proc, engine, prompt, emit)
            finally:
                if proc.returncode is None:
                    proc.kill()
                    await proc.communicate()
    if not "".join(content).strip():
        raise ValueError("引擎没有返回文本")
    return "".join(content), usage
