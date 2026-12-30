import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitFork,
  PanelRight,
  Play,
  RefreshCw,
  Terminal,
  X,
  Check,
  Undo2,
  Globe,
  Smartphone,
} from 'lucide-react'
import { rpc } from './rpc'
import { useConfirmAction } from './ConfirmDialog'
import { errorText, type ChatController } from './useConversations'
import { buildSteps, localPreview, reference } from './workflowModel'
import type { Approval } from './types'

type Project = { id: string; name: string; path: string }
type FileRow = { path: string; directory?: boolean; status?: string; id?: string; time?: string }
type Preview = { path: string; text?: string; diff?: string; id?: string }
type Report = { status?: string; time: string; checks: { name: string; ok: boolean; detail?: string }[] }
type Flow = {
  status?: string
  steps?: {
    id: string
    state: string
    kind: string
    project?: string
    conversation?: string
    result?: string
    repair?: boolean
  }[]
}
type Props = { chat: ChatController; openChat: (cid: string) => void; close: () => void; approvals: Approval[] }
const tabs = ['文件', '变更', '验证', '流程', '工具']
const words: Record<string, string> = {
  waiting: '等待复核',
  pending: '等待中',
  interrupted: '已中断',
  done: '已完成',
  cancelled: '已取消',
  failed: '失败',
  running: '运行中',
  skipped: '已跳过',
  passed: '通过',
}
const nameOf = (path?: string) => path?.split(/[\\/]/).filter(Boolean).pop()

export function WorkbenchButton({ active, path, toggle }: { active: boolean; path?: string; toggle: () => void }) {
  return (
    <button
      className="bench-toggle"
      aria-label="项目工作台"
      aria-expanded={active}
      onClick={toggle}
      title={path || '项目工作台'}
    >
      <PanelRight size={15} />
      工作台<span>{nameOf(path)}</span>
    </button>
  )
}
function usePanel<T>(method: string, enabled = true, path?: string, interval?: number) {
  return useQuery({
    queryKey: ['bench', method, path],
    queryFn: () => rpc.call<T>(method, { path }),
    enabled,
    refetchInterval: interval,
    retry: false,
  })
}

export function Workbench({ chat, openChat, close, approvals }: Props) {
  const confirm = useConfirmAction(),
    qc = useQueryClient()
  const [tab, select] = useState(0),
    [dir, setDir] = useState('.'),
    [preview, show] = useState<Preview>()
  const [line, setLine] = useState(1),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [address, setAddress] = useState('http://localhost:3000'),
    [tasks, setTasks] = useState(''),
    [parallel, setParallel] = useState(false)
  const [mobile, share] = useState<{ url: string; port: number }>()
  const projects = usePanel<{ projects: Project[]; current: string }>('project.list')
  const current = projects.data?.projects.find((p) => p.id === projects.data?.current)
  const files = usePanel<{ entries: FileRow[]; truncated: boolean }>('workspace.tree', tab === 0, dir)
  const git = usePanel<{ files: FileRow[]; git: boolean; head: boolean; branch: string; truncated: boolean }>(
    'workspace.status',
    tab === 1 || tab === 3,
  )
  const history = usePanel<{ changes: FileRow[] }>('workspace.history', tab === 1)
  const report = usePanel<Report>('workspace.report', tab === 2)
  const flow = usePanel<Flow>('workflow.get', tab === 3, undefined, 1800)
  const state = flow.data?.status
  const active = state === 'running' || state === 'waiting'
  const refresh = () => qc.invalidateQueries({ queryKey: ['bench'] })
  const issue = projects.error || [files.error, git.error || history.error, report.error, flow.error, null][tab]
  async function run(fn: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  function switchTo(id: string) {
    if (window.koreNext) return window.koreNext.openProject(id)
    window.open('?project=' + encodeURIComponent(id), '_blank', 'noopener')
  }
  function addProject(fork = false) {
    void run(async () => {
      let project: Project
      if (fork) {
        if (
          !(await confirm({
            title: '创建独立工作树？',
            message: '从当前 HEAD 新建相邻目录和分支。未提交修改留在原项目。',
            confirmLabel: '创建并打开',
          }))
        )
          return
        project = await rpc.call('project.fork')
      } else {
        const path = window.koreNext
          ? await window.koreNext.chooseFolder()
          : window.prompt('输入可信项目的本机绝对路径')
        if (!path) return
        project = await rpc.call('project.add', { path })
      }
      await refresh()
      await switchTo(project.id)
    })
  }
  function open(row: FileRow) {
    if (row.directory) {
      setDir(row.path)
      return
    }
    void run(async () => {
      const data = await rpc.call(row.id ? 'workspace.change' : tab === 1 ? 'workspace.diff' : 'workspace.read', {
        path: row.path,
        id: row.id,
      })
      setLine(1)
      show({ ...data, path: row.path, id: row.id })
    })
  }
  function row(item: FileRow) {
    const Icon = item.directory ? Folder : FileCode2
    return (
      <button className="bench-row" key={item.id || item.path} title={item.path} onClick={() => open(item)}>
        {item.status ? <code>{item.status}</code> : <Icon size={16} />}
        <span>{tab === 0 ? nameOf(item.path) : item.path}</span>
        {item.time && <small>{new Date(item.time).toLocaleString()}</small>}
        {item.directory && <ChevronRight size={14} />}
      </button>
    )
  }
  function control(action: string) {
    void run(async () => {
      const steps = action === 'start' ? buildSteps(tasks, parallel) : undefined
      if (
        action !== 'cancel' &&
        !(await confirm({
          title: action === 'repair' ? '修复并重新检查？' : '确认推进流程？',
          message:
            action === 'start'
              ? parallel
                ? '每项任务会从 HEAD 新建目录和分支，以内置引擎执行。请在各自的项目窗口处理审批。'
                : '内置引擎按顺序在此目录执行任务，每步完成后检查变更。'
              : '已执行的操作会保留。请先核对文件与任务状态，避免重复操作。',
          confirmLabel: '确认',
        }))
      )
        return
      await rpc.call('workflow.control', { action, steps })
      await refresh()
    })
  }
  return (
    <aside className="bench" aria-label="项目工作台">
      <div className="bench-top">
        <FolderOpen size={18} />
        <select
          aria-label="切换项目"
          title={current?.path}
          value={current?.id || ''}
          onChange={(e) => void run(async () => switchTo(e.target.value))}
        >
          {projects.data?.projects.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
              {projects.data?.projects.some((other) => other.id !== p.id && other.name === p.name)
                ? ' · ' + p.path
                : ''}
            </option>
          ))}
        </select>
        <button title="打开项目" aria-label="打开项目" onClick={() => addProject()}>
          <FolderPlus size={17} />
        </button>
        <button
          title="刷新"
          onClick={() =>
            void run(async () => {
              show(undefined)
              await refresh()
            })
          }
        >
          <RefreshCw size={15} />
        </button>
        <button title="关闭工作台" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <nav>
        {tabs.map((t, i) => (
          <button
            key={t}
            aria-pressed={tab === i}
            onClick={() => {
              select(i)
              show(undefined)
              setError('')
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      <div className="bench-scroll" aria-busy={busy}>
        {busy && <progress aria-label="处理中" />}
        {(error || issue) && <p role="alert">{error || errorText(issue)}</p>}
        {preview ? (
          <>
            <button className="bench-row" onClick={() => show(undefined)}>
              <ArrowLeft size={16} />
              <span>{preview.path}</span>
            </button>
            {preview.text !== undefined ? (
              <>
                <div className="bench-line">
                  起始行
                  <input
                    type="number"
                    min="1"
                    aria-label="起始行"
                    value={line}
                    onChange={(e) => setLine(+e.target.value)}
                  />
                  <button
                    className="primary"
                    onClick={() => {
                      chat.edit(
                        [chat.session.draft, reference(preview.path, preview.text || '', line)]
                          .filter(Boolean)
                          .join('\n'),
                      )
                      openChat(chat.selected)
                      close()
                    }}
                  >
                    引用到对话
                  </button>
                </div>
                <pre className="bench-code">
                  {preview.text
                    .split('\n')
                    .slice(0, 3000)
                    .map((s, i) => (
                      <span key={i}>
                        <i>{i + 1}</i>
                        {s + '\n'}
                      </span>
                    ))}
                </pre>
                {preview.text.split('\n').length > 3000 && <p>预览前 3000 行</p>}
              </>
            ) : (
              <>
                {preview.id && (
                  <button
                    onClick={() =>
                      void run(async () => {
                        if (
                          await confirm({
                            title: '回退这次写入？',
                            message: preview.path + ' 将还原到写入前。若文件已有新修改，操作会停止。',
                            confirmLabel: '回退',
                            destructive: true,
                          })
                        ) {
                          await rpc.call('workspace.restore', { id: preview.id })
                          show(undefined)
                          await refresh()
                        }
                      })
                    }
                  >
                    <Undo2 size={15} />
                    回退这次写入
                  </button>
                )}
                <pre className="bench-code">
                  {(preview.diff || '无文本差异')
                    .split('\n')
                    .slice(0, 3000)
                    .map((s, i) => (
                      <span
                        className={
                          s.startsWith('+')
                            ? 'plus'
                            : s.startsWith('-')
                              ? 'minus'
                              : s.startsWith('@@')
                                ? 'range'
                                : ''
                        }
                        key={i}
                      >
                        {s + '\n'}
                      </span>
                    ))}
                </pre>
              </>
            )}
          </>
        ) : tab === 0 ? (
          <>
            <div className="bench-line">
              {dir !== '.' ? (
                <button onClick={() => setDir(dir.split('/').slice(0, -1).join('/') || '.')}>
                  <ArrowLeft size={15} />
                  {dir}
                </button>
              ) : (
                <strong>项目文件</strong>
              )}
              <small>{files.data?.entries.length} 项</small>
            </div>
            {files.data?.entries.map(row)}
            {files.data?.truncated && <p>仅显示前 500 项</p>}
            {files.data?.entries.length === 0 && <p>此目录没有可预览的文件。点击顶部文件夹按钮打开其他项目。</p>}
          </>
        ) : tab === 1 ? (
          <>
            <div className="bench-line">
              <strong>
                <GitBranch size={15} /> {git.data?.branch || '本地目录'}
              </strong>
              {git.data?.head && (
                <button onClick={() => addProject(true)}>
                  <GitFork size={15} />
                  新建工作树
                </button>
              )}
            </div>
            {git.data?.files.map(row)}
            {git.data?.truncated && <p>仅显示前 500 项</p>}
            {!git.data?.files.length && (
              <p>{git.data?.git ? '没有可审查的 Git 变更' : '请打开 Git 仓库根目录查看分支和差异。'}</p>
            )}
            <h3>写入记录</h3>
            {history.data?.changes.map(row)}
            {!history.data?.changes.length && <p>内置引擎写入文件后，可在此查看和回退。</p>}
          </>
        ) : tab === 2 ? (
          <>
            <div className="bench-line">
              <strong>本地检查</strong>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await rpc.call('workspace.verify')
                    await refresh()
                  })
                }
              >
                <Play size={14} />
                运行检查
              </button>
            </div>
            <p>检查暂存区和工作区的空白错误，以及变更中的 Python 和 JSON 语法。普通目录只检查顶层文件。</p>
            <h3>
              {words[report.data?.status || ''] || '尚未运行'}{' '}
              <small>{report.data?.time && new Date(report.data.time).toLocaleString()}</small>
            </h3>
            {report.data?.checks?.map((c) => (
              <div className="bench-check" key={c.name}>
                {c.ok ? <Check size={16} /> : <X size={16} />} {c.name}
                {c.detail && <pre>{c.detail}</pre>}
              </div>
            ))}
          </>
        ) : tab === 3 ? (
          <>
            <div className="bench-line">
              <strong>任务流程</strong>
              <small>{words[state || '']}</small>
            </div>
            {flow.data?.steps?.map((s) => (
              <details key={s.id}>
                <summary>
                  {s.id} · {words[s.state]}
                </summary>
                <p>{s.result}</p>
                {s.project && s.project !== current?.id ? (
                  <button onClick={() => switchTo(s.project!)}>打开子项目</button>
                ) : (
                  s.conversation && (
                    <button
                      onClick={() => {
                        openChat(s.conversation!)
                        close()
                      }}
                    >
                      查看子会话
                    </button>
                  )
                )}
              </details>
            ))}
            {state && state !== 'running' && state !== 'done' && (
              <button disabled={busy} onClick={() => control('continue')}>
                {state === 'waiting' ? '通过复核' : '继续 / 重试'}
              </button>
            )}
            {state === 'failed' &&
              flow.data?.steps?.some((s) => s.state === 'failed' && s.kind === 'verify' && !s.repair) && (
                <button onClick={() => control('repair')}>尝试修复一次</button>
              )}
            {active ? (
              <button onClick={() => control('cancel')}>取消流程</button>
            ) : (
              <>
                <p>每行一个任务，逐项检查，最后由你复核。新流程会替换上一份进度，保留子会话。</p>
                <textarea
                  rows={5}
                  aria-label="任务列表"
                  placeholder={'梳理项目入口\n检查异常处理'}
                  value={tasks}
                  onChange={(e) => setTasks(e.target.value)}
                />
                <label>
                  <input
                    type="checkbox"
                    disabled={!git.data?.head}
                    checked={parallel}
                    onChange={(e) => setParallel(e.target.checked)}
                  />
                  独立工作树并行执行 · 最多 2 项
                </label>
                <button className="primary" disabled={busy || !tasks.trim()} onClick={() => control('start')}>
                  <Play size={14} />
                  启动流程
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <strong>本地工具</strong>
            <p>{current?.path}</p>
            {window.koreNext?.platform === 'win32' && (
              <button
                className="bench-row"
                onClick={() =>
                  void run(async () => {
                    if (
                      current &&
                      (await confirm({
                        title: '在此打开 PowerShell？',
                        message: '使用你的 Windows 权限，命令由你手动输入。\n' + current.path,
                        confirmLabel: '打开终端',
                      }))
                    )
                      await window.koreNext?.terminal(current.path)
                  })
                }
              >
                <Terminal size={16} />
                打开 PowerShell
              </button>
            )}
            <div className="bench-line">
              <input aria-label="本地预览地址" value={address} onChange={(e) => setAddress(e.target.value)} />
              <button
                onClick={() =>
                  void run(async () => {
                    const url = localPreview(address)
                    if (window.koreNext) await window.koreNext.openExternal(url)
                    else window.open(url, '_blank', 'noopener')
                  })
                }
              >
                <Globe size={16} />
                预览
              </button>
            </div>
            <h3>手机审批</h3>
            <p>
              仅通过你自己的 SSH 端口转发访问。链接有效期 5
              分钟，可查看本次操作参数并决定一次。新链接会替换旧链接。
            </p>
            {!approvals.length && <small>没有待审批操作</small>}
            {approvals.map((a) => (
              <button
                key={a.id}
                className="bench-row"
                onClick={() =>
                  void run(async () => {
                    if (
                      await confirm({
                        title: '为这项审批生成链接？',
                        message: a.reason + '。持有链接的人可以查看参数并决定一次。',
                        confirmLabel: '生成链接',
                      })
                    )
                      share(await rpc.call('mobile.start', { id: a.id }))
                  })
                }
              >
                <Smartphone size={15} />
                {a.reason}
              </button>
            ))}
            {mobile && (
              <>
                <p>转发端口 {mobile.port} 后在手机打开</p>
                <input readOnly aria-label="审批链接" value={mobile.url} onFocus={(e) => e.target.select()} />
              </>
            )}
            <button
              onClick={() =>
                void run(async () => {
                  await rpc.call('mobile.revoke')
                  share(undefined)
                })
              }
            >
              撤销当前链接
            </button>
          </>
        )}
      </div>
    </aside>
  )
}
