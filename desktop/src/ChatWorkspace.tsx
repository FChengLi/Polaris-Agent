import { useLayoutEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUp,
  BookOpen,
  ChartColumn,
  ChevronDown,
  CircleCheck,
  ClipboardList,
  CodeXml,
  FileText,
  Folder,
  Gauge,
  ListTree,
  Pencil,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import type { View } from './App'
import { ArtifactInline, ChatMessage, InlineApproval, PlanDecision, Transcript } from './ChatMessages'
import { currentApproval, shouldSend } from './chatState'
import PolarisMascot, { winterArt } from './PolarisMascot'
import { rpc } from './rpc'
import type { Approval, Artifact, Run, Task } from './types'
import type { ChatController } from './useConversations'

type Props = {
  chat: ChatController
  navigate(view: View): void
  openRun(id: string): void
  connected: boolean
  model?: string
  workspace?: string
}

const prompts = [
  {
    title: '梳理项目',
    icon: ListTree,
    text: '梳理当前项目的目录结构、核心模块和启动方式，标出适合先阅读的文件。',
  },
  { title: '检查代码', icon: CodeXml, text: '检查当前改动，按影响程度列出潜在问题、对应位置和修复建议。' },
  { title: '分析数据', icon: ChartColumn, text: '分析下面的数据，找出主要趋势和异常值，并说明判断依据。\n' },
  { title: '整理纪要', icon: FileText, text: '把以下记录整理成会议纪要，并列出待办事项、负责人和时间。\n' },
  {
    title: '起草周报',
    icon: ClipboardList,
    text: '根据以下进展起草一份周报，分为本周成果、待解决问题和下周安排。\n',
  },
]

function TaskProgress({ task }: { task: Task }) {
  const done = task.steps.filter((step) => step.status === 'completed').length
  const current =
    task.steps.find((step) => ['in_progress', 'blocked'].includes(step.status)) ??
    task.steps.find((step) => step.status === 'pending')
  const label: Record<string, string> = {
    pending: '待处理',
    completed: '已完成',
    in_progress: '进行中',
    skipped: '已跳过',
    blocked: '受阻',
  }
  return (
    <details className="step-progress">
      <summary>
        <ClipboardList size={16} />
        <strong>{task.title}</strong>
        {current && <span>{current.title}</span>}
        {task.steps.length > 0 && (
          <small>
            {done} / {task.steps.length} 步
          </small>
        )}
        <ChevronDown size={15} />
      </summary>
      <ol>
        {task.steps.map((step) => (
          <li key={step.id}>
            <span className={'status ' + step.status}>{label[step.status] || step.status}</span>
            {step.title}
          </li>
        ))}
      </ol>
    </details>
  )
}

function ModeSwitch({ chat }: { chat: ChatController }) {
  return (
    <div className="mode-switch" role="group" aria-label="运行模式">
      <button
        aria-pressed={chat.session.mode === 'normal'}
        onClick={() => chat.setMode('normal')}
        title="直接开始处理任务"
      >
        <Play size={16} />
        执行模式
      </button>
      <button
        aria-pressed={chat.session.mode === 'plan'}
        onClick={() => chat.setMode('plan')}
        title="先生成计划，确认后再执行"
      >
        <ClipboardList size={17} />
        计划模式
      </button>
    </div>
  )
}

function Composer({
  chat,
  navigate,
  connected,
  workspace,
  model,
  welcome,
  running,
  runId,
}: Props & { welcome: boolean; running: boolean; runId?: string }) {
  const { session, creating, selected } = chat
  const engines = useQuery({
    queryKey: ['engines'],
    queryFn: () => rpc.call<{ id: string; label: string; installed: boolean }[]>('engine.list'),
  })
  const field = useRef<HTMLTextAreaElement>(null)
  const path = workspace?.split(/[\\/]/).filter(Boolean).pop()
  const canSend = connected && !creating && !running && !!session.draft.trim()
  useLayoutEffect(() => {
    const input = field.current
    if (
      input &&
      (chat.focus || session.request) &&
      !document.querySelector('[role="dialog"], [role="alertdialog"]')
    ) {
      input.focus({ preventScroll: true })
    }
  }, [chat.focus, selected, session.request])
  useLayoutEffect(() => {
    const input = field.current
    if (!input) return
    function resize() {
      if (!input) return
      input.style.height = 'auto'
      input.style.height = input.scrollHeight + 'px'
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [session.draft, welcome])
  function prompt(text: string) {
    chat.edit(session.draft ? session.draft + '\n' + text : text)
    field.current?.focus()
  }
  return (
    <div className="composer-area">
      {welcome && (
        <>
          <h1>今天想先完成什么？</h1>
          <ModeSwitch chat={chat} />
          <div className="prompt-shelf">
            <div className="quick-prompts">
              {prompts.map(({ title, icon: Icon, text }) => (
                <button key={title} title={text} disabled={creating} onClick={() => prompt(text)}>
                  <Icon size={16} />
                  {title}
                </button>
              ))}
            </div>
            <svg className="snow-bank" viewBox="0 0 940 12" preserveAspectRatio="none" aria-hidden="true">
              <path
                d="M0 12 Q32 10 55 9 T105 7 Q128 4 140 8 T205 9 Q255 5 290 8 T370 9 Q410 7 430 8 T485 9 Q545 3 570 8 T660 9 Q702 4 760 7 T800 4 Q840 -2 868 5 T940 12Z"
                fill="currentColor"
              />
              <circle cx="518" cy="5" r="4.8" fill="#f7fcff" />
            </svg>
            <img className="winter-art" src={winterArt} alt="" draggable={false} />
          </div>
        </>
      )}
      <div className="input-sheet">
        <textarea
          ref={field}
          rows={1}
          value={session.draft}
          readOnly={creating && !selected}
          aria-label="消息内容"
          placeholder={
            running
              ? '可以先写下条消息…'
              : session.mode === 'plan'
                ? '描述目标和限制，先一起制定计划…'
                : welcome
                  ? '从一个想法、问题或一段材料开始…'
                  : '输入消息…'
          }
          onChange={(event) => chat.edit(event.target.value)}
          onKeyDown={(event) => {
            if (!shouldSend(event.nativeEvent)) return
            event.preventDefault()
            if (canSend) void chat.submit()
          }}
        />
        <div className="input-tools">
          {!welcome && <ModeSwitch chat={chat} />}
          <button title="查看操作审批" aria-label="审批" onClick={() => navigate('approvals')}>
            <ShieldCheck size={17} />
            <span>审批</span>
          </button>
          <button title="查看记忆与任务" aria-label="记忆" onClick={() => navigate('memory')}>
            <BookOpen size={17} />
            <span>记忆</span>
          </button>
          <select
            aria-label="执行引擎"
            title="执行引擎 · 外部引擎仅移交文本"
            className="engine-select"
            value={session.engine || 'builtin'}
            disabled={running || creating}
            onChange={(e) => chat.setEngine(e.target.value)}
          >
            <option value="builtin">内置</option>
            {engines.data?.map((e) => (
              <option key={e.id} value={e.id} disabled={!e.installed}>
                {e.label}
                {e.installed ? '' : ' · 未检测到'}
              </option>
            ))}
          </select>
          <button
            className="model-picker"
            aria-label="模型设置"
            title={model ? '模型设置 · ' + model : '配置模型'}
            onClick={() => navigate('settings')}
          >
            <Gauge size={16} />
            <span>{model || '配置模型'}</span>
            <ChevronDown size={14} />
          </button>
          {running ? (
            <button
              className="interrupt"
              disabled={!runId || !connected}
              onClick={() => runId && chat.interrupt(runId)}
            >
              <Square size={14} />
              {runId ? '中断' : '发送中'}
            </button>
          ) : (
            <button className="submit-chat" disabled={!canSend} onClick={() => chat.submit()}>
              <ArrowUp size={18} />
              {creating ? '创建中' : '发送'}
            </button>
          )}
        </div>
        {welcome && (
          <div className="input-hints">
            <span title={workspace}>
              <Folder size={15} />
              {path || '本地工作区'}
            </span>
            <span>Enter 发送 · Shift + Enter 换行</span>
          </div>
        )}
      </div>
    </div>
  )
}

export default function ChatWorkspace(props: Props) {
  const { chat, openRun } = props
  const { selected, session, detail } = chat
  const [editing, setEditing] = useState('')
  const params = { conversation_id: selected }
  const runs = useQuery({
    queryKey: ['runs', selected],
    enabled: !!selected,
    queryFn: () => rpc.call<{ runs: Run[] }>('run.list', { ...params, limit: 20 }).then((value) => value.runs),
  })
  const active = runs.data?.find((item) => item.status === 'running' && item.is_active !== false)
  const latest = active || runs.data?.[0]
  const runId = session.live?.runId || active?.id
  const running = !!(runId || session.request)
  const tasks = useQuery({
    queryKey: ['tasks', selected],
    enabled: !!selected,
    queryFn: () =>
      rpc.call<{ tasks: Task[] }>('task.list', { ...params, limit: 100 }).then((value) => value.tasks),
  })
  const plans = useQuery({
    queryKey: ['tasks', selected, 'pending'],
    enabled: !!selected,
    queryFn: () =>
      rpc.call<{ tasks: Task[] }>('task.list', { ...params, status: 'pending' }).then((value) => value.tasks),
  })
  const approvals = useQuery({
    queryKey: ['approvals', 'chat', selected, runId],
    enabled: !!selected && !!runId,
    queryFn: () =>
      rpc
        .call<{ approvals: Approval[] }>('approval.list', {
          ...params,
          run_id: runId,
          status: 'pending',
        })
        .then((value) => value.approvals),
    refetchInterval: 15000,
  })
  const artifacts = useQuery({
    queryKey: ['artifacts', selected],
    enabled: !!selected,
    queryFn: () =>
      rpc
        .call<{ artifacts: Artifact[] }>('artifact.list', { ...params, limit: 50 })
        .then((value) => value.artifacts),
  })
  const approval = currentApproval(approvals.data, selected, runId)
  const task = tasks.data?.find((item) => item.status === 'active' || item.status === 'blocked')
  const messages = detail.data?.messages || []
  const requestText = session.request?.text
  const welcome =
    !selected || (detail.isSuccess && !messages.length && !running && !latest && !task && !plans.data?.length)
  const failed = [runs, tasks, plans, artifacts, approvals].filter((query) => query.isError)
  const item = detail.data?.conversation
  if (selected && detail.isLoading)
    return (
      <div className="chat-feedback" role="status">
        <PolarisMascot />
        正在读取会话…
      </div>
    )
  if (selected && detail.isError && !detail.data)
    return (
      <div className="chat-feedback" role="alert">
        会话加载失败<button onClick={() => detail.refetch()}>重试</button>
        <button onClick={() => chat.open()}>返回新会话</button>
      </div>
    )
  return (
    <section className={welcome ? 'chat-screen welcome' : 'chat-screen thread'}>
      {item && (
        <header className="thread-header">
          {editing === selected ? (
            <form
              key={selected}
              onSubmit={async (event) => {
                event.preventDefault()
                const value = String(new FormData(event.currentTarget).get('title')).trim()
                if (value && (await chat.rename(selected, value))) setEditing('')
              }}
            >
              <input
                name="title"
                autoFocus
                aria-label="会话标题"
                maxLength={120}
                required
                defaultValue={item.title}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !event.nativeEvent.isComposing) setEditing('')
                }}
              />
              <button type="submit">保存</button>
              <button type="button" onClick={() => setEditing('')}>
                取消
              </button>
            </form>
          ) : (
            <>
              <h2 title={item.title}>{item.title}</h2>
              <button title="重命名会话" aria-label="重命名会话" onClick={() => setEditing(selected)}>
                <Pencil size={15} />
              </button>
              <button title="删除会话" aria-label="删除会话" disabled={running} onClick={() => chat.remove(item)}>
                <Trash2 size={15} />
              </button>
            </>
          )}
          {latest && (
            <button className="open-run" onClick={() => openRun(latest.id)}>
              {running ? (
                <RefreshCw size={15} />
              ) : latest.status === 'completed' ? (
                <CircleCheck size={15} />
              ) : (
                <ClipboardList size={15} />
              )}
              {running ? '运行中' : '查看运行'}
            </button>
          )}
        </header>
      )}
      {!welcome && (
        <>
          {task && <TaskProgress key={task.id} task={task} />}
          {failed.length > 0 && (
            <div className="chat-feedback" role="alert">
              部分运行信息加载失败
              <button onClick={() => failed.forEach((query) => void query.refetch())}>重试</button>
            </div>
          )}
          <Transcript key={selected} requestId={session.request?.id}>
            {messages.map((message, index) => (
              <ChatMessage key={index} message={message} />
            ))}
            {requestText &&
              !(messages.at(-1)?.role === 'user' && messages.at(-1)?.content === requestText) &&
              !session.live && <ChatMessage message={{ role: 'user', content: requestText }} />}
            {session.live && (
              <ChatMessage
                message={{ role: 'assistant', content: session.live.content, reasoning: session.live.reasoning }}
                live={session.live}
              />
            )}
            {!running &&
              plans.data
                ?.filter((item) => item.owner_conversation_id === selected)
                .map((plan) => (
                  <PlanDecision key={plan.id} task={plan} onAccepted={() => chat.setMode('normal')} />
                ))}
            {artifacts.data?.map((artifact) => <ArtifactInline key={artifact.id} item={artifact} />)}
            {!running && latest && ['failed', 'cancelled', 'interrupted'].includes(latest.status) && (
              <div className="run-retry">
                <span>{latest.status === 'failed' ? latest.error || '运行失败' : '运行已停止'}</span>
                <button onClick={() => chat.submit(latest.id)}>
                  <RefreshCw size={15} />
                  恢复
                </button>
              </div>
            )}
          </Transcript>
          {approval && <InlineApproval key={approval.id} item={approval} />}
        </>
      )}
      {session.error && (
        <div className="chat-feedback" role="alert">
          <span>{session.error}</span>
          {session.unsent && <button onClick={chat.restore}>追加未发送的内容</button>}
          <button aria-label="关闭错误提示" onClick={chat.dismiss}>
            <X size={14} />
          </button>
        </div>
      )}
      <Composer {...props} welcome={welcome} running={running} runId={runId} />
    </section>
  )
}
