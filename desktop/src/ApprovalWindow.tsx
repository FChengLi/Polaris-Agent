import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ShieldAlert, XCircle } from 'lucide-react'
import { approvalFacts, approvalTitle, permissionScopeLabel } from './approvalPresentation'
import { rpc } from './rpc'
import type { Approval, PermissionScope } from './types'
import { queueDesktopApproval, resolveApproval } from './liveState'
import { useTheme } from './theme'

export default function ApprovalWindow() {
  useTheme()
  const [error, setError] = useState('')
  const [queue, setQueue] = useState<Approval[]>([])
  const [busy, setBusy] = useState(false)
  const [scope, setScope] = useState<PermissionScope>('once')
  const current = queue[0]
  useEffect(() => {
    setScope('once')
    setError('')
  }, [current?.id])

  useEffect(() => {
    rpc.connect()
    const load = () =>
      rpc
        .call<{ approvals: Approval[] }>('approval.list', { status: 'pending', ui_scope: 'desktop', limit: 50 })
        .then((result) => {
          setError('')
          setQueue(
            result.approvals.filter(
              (item) => item.ui_scope === 'desktop' || item.tool_name.startsWith('computer_'),
            ),
          )
        })
        .catch(() => setError('暂时无法加载审批，请检查本地服务连接。'))
    rpc.onStatus = (status) => {
      if (status === 'connected') void load()
    }
    void load()
    const required = rpc.on('approval.required', (approval: Approval) =>
      setQueue((items) => queueDesktopApproval(items, approval)),
    )
    const resolved = rpc.on('approval.resolved', (approval: Approval) =>
      setQueue((items) => resolveApproval(items, approval.id)),
    )
    return () => {
      required()
      resolved()
      rpc.onStatus = undefined
    }
  }, [])

  const summary = useMemo(() => (current ? JSON.stringify(current.arguments, null, 2) : ''), [current])
  const decide = async (yes: boolean) => {
    if (!current || busy) return
    setBusy(true)
    try {
      await rpc.call(yes ? 'approval.approve' : 'approval.deny', {
        approval_id: current.id,
        scope: yes ? scope : 'once',
      })
      setQueue((items) => resolveApproval(items, current.id))
      setScope('once')
    } catch {
      setError('未能提交决定，请检查审批是否已在其他窗口处理。')
    } finally {
      setBusy(false)
    }
  }
  if (!current && error)
    return (
      <main className="approval-window empty-window" role="alert">
        {error}
        <button onClick={() => location.reload()}>重试</button>
      </main>
    )
  if (!current)
    return (
      <main className="approval-window empty-window">
        <CheckCircle2 />
        <strong>没有待处理的电脑操作</strong>
        <p>窗口可以安全关闭。</p>
      </main>
    )
  return (
    <main className="approval-window">
      {error && <p role="alert">{error}</p>}
      <header>
        <span>
          <ShieldAlert size={19} />
        </span>
        <div>
          <strong>允许 Polaris-Agent 操作这台电脑？</strong>
          <small>{queue.length > 1 ? `另有 ${queue.length - 1} 项等待处理` : '请检查本次操作'}</small>
        </div>
      </header>
      <section>
        <h1>{approvalTitle(current)}</h1>
        <p>{current.reason}</p>
        <p>记住授权仅适用于工具和完整参数都相同的操作；换一个命令或内容需要重新审批。</p>
        <code>{current.tool_name}</code>
        <dl className="approval-facts">
          {approvalFacts(current.arguments).map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <details>
          <summary>查看原始参数</summary>
          <pre>{summary}</pre>
        </details>
      </section>
      <footer>
        <select
          value={scope}
          onChange={(event) => setScope(event.target.value as PermissionScope)}
          aria-label="允许范围"
        >
          {(current.available_scopes || ['once']).map((item) => (
            <option key={item} value={item}>
              {permissionScopeLabel(item)}
            </option>
          ))}
        </select>
        <button disabled={busy} onClick={() => decide(false)}>
          <XCircle size={15} />
          拒绝
        </button>
        <button className="primary" disabled={busy} onClick={() => decide(true)}>
          <CheckCircle2 size={15} />
          允许
        </button>
      </footer>
    </main>
  )
}
