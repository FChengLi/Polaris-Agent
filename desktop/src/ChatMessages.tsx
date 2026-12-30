import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, Check, Copy, FileOutput, ShieldCheck, TriangleAlert, Wrench } from 'lucide-react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { artifactContentUrl } from './apiConfig'
import { approvalFacts, approvalTitle, permissionScopeLabel } from './approvalPresentation'
import type { LiveRunState } from './liveState'
import PolarisMascot from './PolarisMascot'
import { rpc } from './rpc'
import { errorText } from './useConversations'
import type { Approval, Artifact, Message, PermissionScope, Task } from './types'

function CopyButton({ text, label }: { text(): string; label: string }) {
  const [result, setResult] = useState('')
  useEffect(() => {
    if (!result) return
    const timer = setTimeout(() => setResult(''), 2400)
    return () => clearTimeout(timer)
  }, [result])
  return (
    <button
      className="copy-action"
      title={result || label}
      aria-label={result || label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text())
          setResult('已复制')
        } catch {
          setResult('复制失败')
        }
      }}
    >
      {result === '已复制' ? <Check size={14} /> : result ? <TriangleAlert size={14} /> : <Copy size={14} />}
      <span aria-live="polite">{result}</span>
    </button>
  )
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const block = useRef<HTMLPreElement>(null)
  return (
    <div className="code-block">
      <CopyButton text={() => block.current?.textContent || ''} label="复制代码" />
      <pre ref={block}>{children}</pre>
    </div>
  )
}

function openLink(url: string) {
  if (!/^https?:\/\//i.test(url)) return
  if (window.koreNext) void window.koreNext.openExternal(url)
  else window.open(url, '_blank', 'noopener,noreferrer')
}

const components: Components = {
  pre: CodeBlock,
  a: ({ href, children }) => (
    <a
      href={href}
      onClick={(event) => {
        if (href && /^https?:\/\//i.test(href)) {
          event.preventDefault()
          openLink(href)
        }
      }}
    >
      {children}
    </a>
  ),
}
const plugins = [remarkGfm]

export const ChatMessage = memo(function ChatMessage({
  message,
  live,
}: {
  message: Message
  live?: LiveRunState
}) {
  const { role, content, reasoning } = message
  if (role === 'tool')
    return (
      <details className="tool-log">
        <summary>
          <Wrench size={14} />
          {message.name || '工具输出'}
        </summary>
        <pre>{content}</pre>
      </details>
    )
  if (!live && !content && !reasoning) return null
  if (role === 'user')
    return (
      <article className="user-message" aria-label="我的消息">
        {content}
      </article>
    )
  return (
    <article className="assistant-message" aria-label={role === 'system' ? '系统消息' : '助手回复'}>
      <PolarisMascot size={35} />
      <div className="message-body">
        {reasoning && (
          <details>
            <summary>{live ? '正在思考' : '思考过程'}</summary>
            <pre>{reasoning}</pre>
          </details>
        )}
        {live?.toolActivity.map((tool) => (
          <details className="tool-log" key={tool.id}>
            <summary>
              <Wrench size={14} />
              {tool.name} · {tool.status === 'running' ? '运行中' : tool.status === 'failed' ? '失败' : '已完成'}
            </summary>
            {tool.summary && <pre>{tool.summary}</pre>}
          </details>
        ))}
        {content ? (
          <ReactMarkdown components={components} remarkPlugins={plugins}>
            {content}
          </ReactMarkdown>
        ) : (
          live && (
            <span className="stream-label" role="status">
              正在处理…
            </span>
          )
        )}
        {live?.budgetStatus && <div className="budget-notice">运行预算 · {live.budgetStatus}</div>}
        {!live && content && <CopyButton label="复制回复" text={() => content} />}
      </div>
    </article>
  )
})

export function Transcript({ children, requestId }: { children: ReactNode; requestId?: number }) {
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const [away, setAway] = useState(false)
  function jump() {
    const node = scroller.current
    if (node) node.scrollTop = node.scrollHeight
    following.current = true
    setAway(false)
  }
  useLayoutEffect(() => {
    if (requestId) jump()
  }, [requestId])
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      if (following.current) jump()
    })
    observer.observe(content.current!)
    observer.observe(scroller.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="transcript">
      <div
        className="transcript-scroll"
        ref={scroller}
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
          following.current = scrollHeight - scrollTop - clientHeight < 48
          setAway(!following.current)
        }}
      >
        <div className="transcript-content" ref={content}>
          {children}
        </div>
      </div>
      {away && (
        <button className="jump-to-end" onClick={jump}>
          <ArrowDown size={15} />
          回到底部
        </button>
      )}
    </div>
  )
}

export function PlanDecision({ task, onAccepted }: { task: Task; onAccepted(): void }) {
  const qc = useQueryClient()
  const decide = useMutation({
    mutationFn: (accept: boolean) =>
      rpc.call(accept ? 'task.plan_accept' : 'task.plan_reject', { task_id: task.id }),
    onSuccess: (_, accepted) => {
      if (accepted) onAccepted()
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  })
  return (
    <section className="plan-decision">
      <header>
        <strong>{task.title}</strong>
        <span className="status pending">等待确认</span>
      </header>
      <ol>
        {task.steps.map((step) => (
          <li key={step.id}>
            {step.title}
            {step.description && <small>{step.description}</small>}
          </li>
        ))}
      </ol>
      <p>接受后进入执行模式，发送下一条消息继续。</p>
      {decide.error && <p role="alert">{errorText(decide.error)}</p>}
      <footer>
        <button disabled={decide.isPending} onClick={() => decide.mutate(false)}>
          退回计划
        </button>
        <button className="primary" disabled={decide.isPending} onClick={() => decide.mutate(true)}>
          接受计划
        </button>
      </footer>
    </section>
  )
}

export function InlineApproval({ item }: { item: Approval }) {
  const [scope, setScope] = useState<PermissionScope>('once')
  const qc = useQueryClient()
  const decide = useMutation({
    mutationFn: (allow: boolean) =>
      rpc.call(allow ? 'approval.approve' : 'approval.deny', {
        approval_id: item.id,
        scope: allow ? scope : 'once',
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['approvals'] }),
  })
  return (
    <section className="approval-prompt" aria-label="操作审批">
      <strong>
        <ShieldCheck size={16} />
        {approvalTitle(item)}
      </strong>
      <p>{item.reason}</p>
      <dl className="approval-facts">
        {approvalFacts(item.arguments).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>检查完整参数</summary>
        <pre>{JSON.stringify(item.arguments, null, 2)}</pre>
      </details>
      {decide.error && <p role="alert">{errorText(decide.error)}</p>}
      <footer>
        <select value={scope} onChange={(e) => setScope(e.target.value as PermissionScope)} aria-label="允许范围">
          {(item.available_scopes || ['once']).map((value) => (
            <option value={value} key={value}>
              {permissionScopeLabel(value)}
            </option>
          ))}
        </select>
        <button disabled={decide.isPending} onClick={() => decide.mutate(false)}>
          拒绝
        </button>
        <button className="primary" disabled={decide.isPending} onClick={() => decide.mutate(true)}>
          允许
        </button>
      </footer>
    </section>
  )
}

export function ArtifactInline({ item }: { item: Artifact }) {
  return (
    <article className="artifact-inline">
      <FileOutput size={18} />
      <div>
        <strong>{item.title}</strong>
        <small>{item.description || item.filename || '交付物'}</small>
      </div>
      {item.kind === 'file' ? (
        <a className="button" href={artifactContentUrl(item.id)}>
          下载
        </a>
      ) : (
        <button disabled={!item.source_url} onClick={() => item.source_url && openLink(item.source_url)}>
          打开
        </button>
      )}
    </article>
  )
}
