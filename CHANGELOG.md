# 更新记录 / Changelog

## 0.2.0 · Windows 工作台 / Windows workbench

### 这次更新了什么

- **项目窗口**。从左下角「工作台」选择本地目录。每个项目独立保存会话、记忆、Wiki、审批与运行记录。切换窗口会保留草稿，模型设置共用。
- **代码审查与回退**。浏览文件，按行引用到聊天，查看 Git 暂存、未暂存与未跟踪文件。内置文件写入保留前后版本，审批或回退期间检测到后续编辑就停止。
- **本地验证**。检查 Git 空白错误、Python 与 JSON 语法，保留最新报告。命令非零退出会在工具结果与执行证据中记录为失败。
- **任务流程**。支持串行任务或最多两个独立 Git 工作树并行，自动检查、人工复核、取消、继续和一次修复复查。只从 HEAD 创建工作树，保留主目录未提交的文件。
- **引擎交接**。每个会话可选择内置引擎，或确认后把有限上下文交给 Codex、Claude Code、OpenCode 或 ACP 程序进行文本处理。外部运行不会自动重放。
- **Windows 工具**。在项目目录打开独立 PowerShell 窗口，在系统浏览器预览本机网页。增加可选的 Docker 只读 Shell。限制本地服务的连接来源，修复关闭窗口时可能向断开的连接回写的问题。
- **手机审批**。按需为单项待办开启独立的回环端口，链接五分钟有效，可撤销，只允许一次决定。手机访问需要自行建立安全端口转发。

### 使用和验证

关闭旧服务后按 [Windows 启动说明](README.md#快速开始windows) 重启。原工作区继续使用已有数据，无需手动迁移。工作台的检查范围、数据保存、权限和外部依赖见[使用指南](docs/windows-workbench.md)。[开发计划](docs/windows-workbench-plan.md)单独维护。

Windows Electron 实测覆盖深浅色、980×650 窗口、中文路径切换、草稿保留、代码引用、差异查看、验证与双工作树流程。多任务演示使用模拟模型。外部引擎使用离线协议样例，审批使用 390×844 的本机浏览器窗口，验证拒绝后链接无法重复使用。未验证真实外部模型账号、Docker Desktop 容器或手机跨设备连接。

独立源码包通过 90 项后端测试和 23 项前端测试，以及静态检查、类型检查和生产构建。

### What's new

- Open **工作台** at the lower left to switch project windows. Each project retains its own conversations, memory, Wiki, approvals and runs. Model settings are shared.
- Browse files, quote selected lines, inspect staged, unstaged and untracked changes, and undo a built-in write if the file still matches its recorded version.
- Check Git whitespace and Python or JSON syntax. Review the latest report. Nonzero command exits now count as tool failures.
- Run sequential steps or up to two parallel tasks in separate Git worktrees. Inspect verification results, request one repair, cancel, resume and review before merging.
- Confirm a limited text handoff to Codex, Claude Code, OpenCode or an ACP executable. External actions are never replayed automatically.
- Launch PowerShell in the project directory, preview local web pages in the system browser, or opt into read-only Docker execution. Host connections are restricted to local clients and trusted development origins.
- Share a single approval through a separate loopback port and a revocable five-minute link. Mobile access requires private port forwarding.

Windows Electron checks covered both themes, the minimum window size, Unicode paths, drafts, file references, diffs, verification and parallel worktrees with a simulated model. CLI protocol tests ran offline. A 390×844 browser test confirmed that a rejected approval link cannot be reused. Live provider accounts, Docker Desktop and physical phone access remain unverified.

## 2026-10-28 — 功能更新 / Feature update

### 新增与改进

- 项目 Wiki：来源记录、关键词检索、人工审核、版本修订与隔离。
- 长期与核心记忆先作为候选保存，审核后才用于后续任务；旧未审核内容迁移为候选。
- Skill 候选增加人工审核，安装保留版本，可将历史内容恢复为新版本。
- Task Spec 按版本保存目标、约束、验收条件，每次运行绑定对应规格。
- 设置页新增知识审核分类及快捷入口，适配 Polaris 的浅色、深色与窄窗口布局。
- 第一条用户消息自动命名会话；过滤任务结束后的反思和迟到流式事件，避免回复状态重新出现。
- 修复 Windows PowerShell 首次检查缺失依赖时可能中止启动的问题。
- 补齐 Agent 记忆列表的审核边界，防止读取候选、隔离或归档记忆。
- 修复 Skill 删除后重装的版本编号冲突，恢复旧版本时保留候选关联，使隔离继续有效。
- 新增审核、迁移及版本恢复回归测试，补充中文源码说明。

### Added and improved

- Project Wiki with source references, keyword search, human review, revisions, and quarantine.
- Long-term and core memories remain candidates until reviewed; legacy unreviewed entries are preserved as candidates.
- Explicit review for learned Skill candidates, retained installation versions, and restoration as a new version.
- Versioned task goals, constraints, and acceptance criteria, with specification binding per run.
- Categorized Knowledge Review in Settings, with a shortcut and Polaris light, dark, and narrow layouts.
- Automatic conversation titles from the first user message; post-run and late streaming events no longer restart completed replies.
- Fixed missing-dependency detection during first launch in Windows PowerShell.
- Restricted model-facing memory listing to reviewed active entries.
- Fixed version conflicts when reinstalling deleted Skills and retained candidate provenance when restoring versions.
- Added regression coverage for review boundaries, migration, and version recovery, plus Chinese source comments.
