"""Local project inspection and guarded, reversible UTF-8 writes."""
from __future__ import annotations

import ast
import asyncio
import difflib
import json
import os
import shutil
import subprocess
import tempfile
import uuid
from datetime import UTC, datetime
from pathlib import Path, PureWindowsPath

from .database import Database

MAX_BYTES = 512 * 1024
SKIP = {".git", ".hg", ".svn", ".ssh", ".aws", ".venv", "__pycache__", "node_modules",
        ".koreagent-next", ".gnupg", ".npmrc", ".netrc", ".pypirc", ".docker", ".azure",
        "credentials", "credentials.json", "secrets.json", "id_rsa", "id_ed25519", "desktop.ini"}


def safe_path(root: Path, raw: str, private: Path | None = None) -> Path:
    parts = raw.replace("\\", "/").split("/")
    if PureWindowsPath(raw).anchor or ":" in raw or "\0" in raw:
        raise ValueError("仅支持项目内的相对路径")
    path = root.resolve()
    if path != root or not path.is_dir():
        raise ValueError("项目根目录已变化，请重新打开")
    for name in parts:
        if name in {"", "."}:
            continue
        key = name.casefold()
        if (name.rstrip(" .") != name or PureWindowsPath(name).is_reserved()
                or key in SKIP or key.startswith((".env", ".polaris-write-"))
                or key.endswith((".pem", ".key", ".pfx", ".p12", ".db", ".sqlite", ".sqlite3"))):
            raise ValueError("受保护的路径")
        path /= name
        if (path.is_symlink() or getattr(path, "is_junction", lambda: False)() or path.resolve() != path
                or (private and path.is_relative_to(private.resolve()))):
            raise ValueError("不支持链接或内部数据目录")
    return path


def read(path: Path) -> bytes | None:
    if not path.exists():
        return None
    if not path.is_file() or path.stat().st_nlink != 1:
        raise ValueError("仅支持普通文件")
    with path.open("rb") as file:
        data = file.read(MAX_BYTES + 1)
    if b"\0" in data or len(data) > MAX_BYTES:
        raise ValueError("仅支持 512 KiB 以内的 UTF-8 文本")
    data.decode()
    return data


def delta(path, before, after):
    return "".join(difflib.unified_diff(
        [line + "\n" for line in (before or "").splitlines()],
        [line + "\n" for line in (after or "").splitlines()], "a/" + path, "b/" + path,
    ))[:120000]


def stamp():
    return datetime.now(UTC).isoformat()


class Workspace:
    def __init__(self, root: Path, db: Database | None = None, private: Path | None = None):
        self.root = root.resolve()
        self.db = db
        self.private = private
        self.lock = asyncio.Lock()

    def path(self, raw):
        return safe_path(self.root, raw, self.private)

    def tree(self, raw="."):
        folder = self.path(raw)
        entries = []
        for p in folder.iterdir():
            rel = p.relative_to(self.root).as_posix()
            try:
                child = self.path(rel)
                if child.is_file() or child.is_dir():
                    entries.append({"path": rel, "directory": child.is_dir()})
            except (OSError, ValueError):
                continue
        entries.sort(key=lambda e: (not e["directory"], e["path"].casefold()))
        return {"entries": entries[:500], "truncated": len(entries) > 500}

    async def write(self, raw, before, after, run_id, call_id):
        async with self.lock:
            path = self.path(raw)
            if after is not None and (len(after) > MAX_BYTES or b"\0" in after):
                raise ValueError("仅支持 512 KiB 以内的 UTF-8 文本")
            if read(path) != before:
                raise ValueError("文件已更改，请重新审查")
            if before == after:
                return
            entry = {"id": uuid.uuid4().hex, "path": path.relative_to(self.root).as_posix(),
                     "run": run_id, "call": call_id, "time": stamp(),
                     "before": None if before is None else before.decode(),
                     "after": None if after is None else after.decode()}
            if self.db:
                await self.db.set_json("change:" + entry["id"], entry)
            if read(self.path(raw)) != before:
                raise ValueError("文件已更改，请重新审查")
            if after is None:
                path.unlink()
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                file = tempfile.NamedTemporaryFile(dir=path.parent, prefix=".polaris-write-", delete=False)
                tmp = Path(file.name)
                try:
                    with file:
                        file.write(after)
                    if read(self.path(raw)) != before:
                        raise ValueError("文件已更改，请重新审查")
                    if before is not None:
                        shutil.copymode(path, tmp)
                        os.replace(tmp, path)
                    elif os.name == "nt":
                        os.rename(tmp, path)  # Windows refuses to overwrite a concurrently created file.
                    else:
                        os.link(tmp, path)
                finally:
                    tmp.unlink(missing_ok=True)
            if self.db:
                entry["applied"] = True
                await self.db.set_json("change:" + entry["id"], entry)

    async def history(self):
        rows = await self.db.fetchall(
            "SELECT json_remove(value_json,'$.before','$.after') AS meta FROM kv "
            "WHERE key LIKE 'change:%' AND json_extract(value_json,'$.applied')=1 ORDER BY rowid DESC LIMIT 100"
        )
        return {"changes": [json.loads(r["meta"]) for r in rows]}

    async def change(self, key, restore=False):
        item = await self.db.get_json("change:" + key)
        if not item or not item.get("applied"):
            raise ValueError("找不到写入记录")
        if restore:
            await self.write(item["path"], None if item["after"] is None else item["after"].encode(),
                             None if item["before"] is None else item["before"].encode(), "restore", key)
        return {"path": item["path"], "diff": delta(item["path"], item["before"], item["after"])}

    async def git(self, *args, check=True):
        self.path(".")
        exe = shutil.which("git")
        if not exe:
            raise ValueError("未检测到 Git")
        proc = await asyncio.create_subprocess_exec(
            exe, "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=NUL" if os.name == "nt"
            else "core.hooksPath=/dev/null", "-c", "color.ui=false", "-c", "core.quotepath=false", *args,
            cwd=self.root, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            env={**{k: v for k, v in os.environ.items() if not k.upper().startswith(("GIT_", "KORENEXT_"))},
                 "GIT_TERMINAL_PROMPT": "0", "GIT_OPTIONAL_LOCKS": "0"},
        )
        try:
            async with asyncio.timeout(30):
                chunks = bytearray()
                while block := await proc.stdout.read(65536):
                    chunks.extend(block)
                    if len(chunks) > 4_000_000:
                        raise ValueError("Git 输出过大，请缩小范围")
                code = await proc.wait()
        finally:
            if proc.returncode is None:
                proc.kill()
                await proc.communicate()
        text = chunks.decode("utf-8", "replace")
        if check and code:
            raise ValueError(text[:1000] or "Git 命令失败")
        return code, text

    async def status(self):
        self.path(".")
        if not shutil.which("git") or not (self.root / ".git").exists():
            return {"git": False, "files": []}
        _, text = await self.git("status", "--porcelain=v1", "--no-renames", "-z", "--untracked-files=all")
        files = []
        for row in text.split("\0"):
            if len(row) < 4:
                continue
            try:
                self.path(row[3:])
            except (ValueError, OSError):
                continue
            files.append({"status": row[:2], "path": row[3:]})
        _, branch = await self.git("branch", "--show-current")
        rc, _ = await self.git("rev-parse", "--verify", "HEAD", check=False)
        return {"git": True, "branch": branch.strip() or "HEAD", "head": not rc,
                "files": files[:500], "truncated": len(files) > 500}

    async def diff(self, raw):
        path = self.path(raw)
        content = read(path)
        status = await self.status()
        code = next((f["status"] for f in status["files"] if f["path"] == raw), None)
        if not code:
            raise ValueError("文件状态已改变，请刷新")
        if code == "??":
            return {"diff": delta(raw, None, (content or b"").decode())}
        diffs = []
        for flags, title in [(["--cached"], "已暂存"), ([], "工作区")]:
            _, text = await self.git("diff", "--no-ext-diff", "--no-textconv", "--no-renames", *flags, "--", raw)
            if text:
                diffs.append(title + "\n" + text)
        return {"diff": "\n".join(diffs)[:120000]}

    async def worktree(self):
        if not (await self.status()).get("head"):
            raise ValueError("请在已有提交的 Git 根目录创建工作树")
        suffix = uuid.uuid4().hex[:12]
        folder = self.root.parent / ("polaris-" + suffix)
        await self.git("worktree", "add", "-b", "polaris/" + suffix, str(folder), "HEAD")
        return folder

    async def verify(self):
        status = await self.status()
        checks = []
        truncated = status.get("truncated")
        if status["git"]:
            for flags, label in [([], "工作区空白检查"), (["--cached"], "暂存区空白检查")]:
                rc, text = await self.git("diff", "--no-ext-diff", "--no-textconv", "--check", *flags, check=False)
                checks.append({"name": label, "ok": not rc, "detail": text[:1500]})
            paths = [f["path"] for f in status["files"]]
        else:
            listing = self.tree()
            truncated = listing["truncated"]
            paths = [f["path"] for f in listing["entries"] if not f["directory"]]
        for raw in paths:
            if not raw.lower().endswith((".json", ".py")):
                continue
            try:
                content = read(self.path(raw))
                if content is None:
                    continue
                text = content.decode("utf-8-sig")
                if raw.lower().endswith(".py"):
                    ast.parse(text)
                else:
                    json.loads(text)
                checks.append({"name": raw, "ok": True})
            except (OSError, SyntaxError, ValueError, RecursionError) as exc:
                checks.append({"name": raw, "ok": False, "detail": str(exc)[:500]})
        if truncated:
            checks.append({"name": "超过 500 项，检查不完整", "ok": False})
        result = {"time": stamp(), "checks": checks, "path": str(self.root),
                  "status": ("passed" if all(c["ok"] for c in checks) else "failed") if checks else "skipped"}
        await self.db.set_json("verification", result)
        return result
