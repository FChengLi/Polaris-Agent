import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { emptySession, sessionsReducer, type Mode } from './chatState'
import { useConfirmAction } from './ConfirmDialog'
import { rpc, RpcError } from './rpc'
import type { Conversation, Message, TraceEvent } from './types'

export type ChatController = ReturnType<typeof useConversations>
export type ConversationDetail = { conversation: Conversation; messages: Message[] }

export function errorText(error: unknown) {
  if (error instanceof RpcError && error.data && typeof error.data === 'object' && 'message' in error.data) {
    return String(error.data.message)
  }
  return error instanceof Error ? error.message : String(error)
}

export function useConversations(notify: (message: string, tone: 'danger' | 'success') => void) {
  const qc = useQueryClient()
  const confirm = useConfirmAction()
  const [selected, select] = useState('')
  const [sessions, dispatch] = useReducer(sessionsReducer, {})
  const [creating, setCreating] = useState(false)
  const [focus, setFocus] = useState(0)
  const sequence = useRef(0)
  const sending = useRef(new Set<string>())
  const session = sessions[selected] ?? emptySession
  const detail = useQuery({
    queryKey: ['conversation', selected],
    enabled: !!selected,
    queryFn: () => rpc.call<ConversationDetail>('conversation.get', { conversation_id: selected }),
  })

  useEffect(() => {
    // Coalesce token bursts into a single React render per frame. A terminal event
    // always flushes earlier deltas first, even if the window is in the background.
    const queued: TraceEvent[] = []
    let frame = 0
    const flush = () => {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      for (const event of queued) dispatch({ type: 'event', cid: String(event.conversation_id), event })
      queued.length = 0
    }
    const agent = rpc.on('agent.event', (event: TraceEvent) => {
      if (!event.conversation_id) return
      if (event.type === 'assistant_delta' || event.type === 'reasoning_delta') {
        const previous = queued.at(-1)
        if (previous && previous.type === event.type && previous.run_id === event.run_id) {
          previous.delta = String(previous.delta) + String(event.delta)
        } else queued.push({ ...event })
        if (!frame) frame = requestAnimationFrame(flush)
        return
      }
      flush()
      dispatch({ type: 'event', cid: String(event.conversation_id), event })
    })
    const status = rpc.on('run.status', ({ conversation_id: cid, run_id: runId, status }) => {
      if (!cid) return
      if (status !== 'running' && status !== 'pending') {
        flush()
        dispatch({ type: 'stopped', cid, runId })
        void qc.invalidateQueries({ queryKey: ['conversation', cid] })
        void qc.invalidateQueries({ queryKey: ['tasks', cid] })
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      agent()
      status()
    }
  }, [qc])

  const disconnected = useCallback(() => dispatch({ type: 'disconnected' }), [])
  function open(cid = '') {
    select(cid)
    setFocus((value) => value + 1)
  }
  function edit(draft: string) {
    dispatch({ type: 'edit', cid: selected, draft })
  }
  function setMode(mode: Mode) {
    dispatch({ type: 'mode', cid: selected, mode })
  }

  async function submit(recoverId?: string) {
    const text = recoverId ? '' : session.draft.trim()
    if ((!text && !recoverId) || session.request || session.live || sending.current.has(selected)) return
    sending.current.add(selected)
    const engine = session.engine || 'builtin'
    if (
      !recoverId &&
      engine !== 'builtin' &&
      !(await confirm({
        title: '移交给 ' + engine + '？',
        message:
          '当前消息、最近四条对话和任务摘要会交给本机 CLI，可能发送给其模型服务。只移交文本，请确认未包含密钥。外部工具使用自身权限，仅使用可信程序。',
        confirmLabel: '确认移交',
      }))
    ) {
      sending.current.delete(selected)
      return
    }
    let cid = selected
    // A blank workspace is local until its first send. Never create empty rows on startup.
    if (!cid) {
      setCreating(true)
      try {
        const { conversation } = await rpc.call<{ conversation: Conversation }>('conversation.create')
        cid = conversation.id
        sending.current.add(cid)
        qc.setQueryData(['conversation', cid], { conversation, messages: [] })
        select((current) => current || cid)
        void qc.invalidateQueries({ queryKey: ['conversations'] })
      } catch (error) {
        notify(errorText(error), 'danger')
        return
      } finally {
        sending.current.delete('')
        setCreating(false)
      }
    }
    const id = ++sequence.current
    dispatch({ type: 'started', cid, id, text, fromWelcome: !selected })
    try {
      if (recoverId) await rpc.call('run.recover', { run_id: recoverId })
      else
        await rpc.call('conversation.send', {
          conversation_id: cid,
          content: text,
          mode: session.mode,
          engine,
          handoff: engine !== 'builtin',
        })
      dispatch({ type: 'settled', cid, id })
    } catch (error) {
      const cancelled = error instanceof RpcError && error.message === 'Request cancelled'
      const persisted =
        error instanceof RpcError && !!error.data && typeof error.data === 'object' && 'run_id' in error.data
      dispatch({
        type: 'settled',
        cid,
        id,
        error: cancelled ? undefined : errorText(error),
        restore: !cancelled && !persisted,
      })
    } finally {
      sending.current.delete(cid)
      for (const key of [['conversation', cid], ['conversations'], ['runs', cid], ['tasks', cid]]) {
        void qc.invalidateQueries({ queryKey: key })
      }
    }
  }

  async function interrupt(runId: string) {
    if (
      !(await confirm({
        title: '中断当前运行？',
        message: '执行将停止。已有的检查点可用于稍后恢复。',
        confirmLabel: '中断运行',
      }))
    )
      return
    try {
      await rpc.call('run.interrupt', { run_id: runId })
    } catch (error) {
      notify(errorText(error), 'danger')
    } finally {
      void qc.invalidateQueries({ queryKey: ['runs'] })
    }
  }

  async function rename(cid: string, title: string) {
    try {
      await rpc.call('conversation.rename', { conversation_id: cid, title })
      void qc.invalidateQueries({ queryKey: ['conversation', cid] })
      void qc.invalidateQueries({ queryKey: ['conversations'] })
      return true
    } catch (error) {
      notify(errorText(error), 'danger')
      return false
    }
  }

  async function remove(item: Conversation) {
    if (
      !(await confirm({
        title: '删除这个会话？',
        message: '“' + item.title + '” 的消息和草稿将一起删除，此操作无法撤销。',
        confirmLabel: '删除会话',
        destructive: true,
      }))
    )
      return false
    try {
      await rpc.call('conversation.delete', { conversation_id: item.id })
      select((cid) => (cid === item.id ? '' : cid))
      dispatch({ type: 'delete', cid: item.id })
      qc.removeQueries({ queryKey: ['conversation', item.id] })
      void qc.invalidateQueries({ queryKey: ['conversations'] })
      return true
    } catch (error) {
      notify(errorText(error), 'danger')
      return false
    }
  }

  return {
    selected,
    sessions,
    session,
    detail,
    creating,
    focus,
    open,
    edit,
    setMode,
    setEngine: (engine: string) => dispatch({ type: 'engine', cid: selected, engine }),
    submit,
    interrupt,
    rename,
    remove,
    disconnected,
    dismiss: () => dispatch({ type: 'dismiss', cid: selected }),
    restore: () => dispatch({ type: 'restore', cid: selected }),
  }
}
