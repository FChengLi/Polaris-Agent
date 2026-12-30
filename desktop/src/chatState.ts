import { reduceAgentEvent, type LiveRunState } from './liveState'
import type { Approval, Run, TraceEvent } from './types'

export type Mode = Run['mode']
export type Session = {
  engine?: string
  draft: string
  mode: Mode
  request?: { id: number; text: string }
  live: LiveRunState | null
  error?: string
  unsent?: string
}

export const emptySession: Session = { draft: '', mode: 'normal', live: null }
export type Sessions = Record<string, Session>
type Action =
  | { type: 'engine'; cid: string; engine: string }
  | { type: 'edit'; cid: string; draft: string }
  | { type: 'mode'; cid: string; mode: Mode }
  | { type: 'started'; cid: string; id: number; text: string; fromWelcome: boolean }
  | { type: 'settled'; cid: string; id: number; error?: string; restore?: boolean }
  | { type: 'event'; cid: string; event: TraceEvent }
  | { type: 'stopped'; cid: string; runId: string }
  | { type: 'dismiss' | 'restore' | 'delete'; cid: string }
  | { type: 'disconnected' }

export function sessionsReducer(state: Sessions, action: Action): Sessions {
  if (action.type === 'disconnected') {
    return Object.fromEntries(Object.entries(state).map(([id, item]) => [id, { ...item, live: null }]))
  }
  const { cid } = action
  const current = state[cid] ?? emptySession
  const update = (changes: Partial<Session>) => ({ ...state, [cid]: { ...current, ...changes } })
  switch (action.type) {
    case 'engine':
      return update({ engine: action.engine })
    case 'edit':
      return update({ draft: action.draft })
    case 'mode':
      return update({ mode: action.mode })
    case 'started': {
      const next = update({
        draft: action.text ? '' : current.draft,
        mode: action.fromWelcome ? state['']?.mode ?? 'normal' : current.mode,
        request: { id: action.id, text: action.text },
        live: null,
        error: undefined,
        unsent: undefined,
      })
      if (action.fromWelcome) {
        if (state['']?.engine) next[cid].engine = state[''].engine
        delete next['']
      }
      return next
    }
    case 'event': {
      const event = action.event
      if (!cid || event.conversation_id !== cid || !event.run_id) return state
      // Only a start event may replace the active stream. Late deltas must not reopen it.
      if (event.type !== 'agent_started' && current.live?.runId !== event.run_id) return state
      const live = reduceAgentEvent(current.live, event)
      if (live === current.live) return state
      return update({ live: live?.status === 'running' ? live : null })
    }
    case 'stopped':
      return current.live?.runId === action.runId ? update({ live: null }) : state
    case 'settled': {
      if (current.request?.id !== action.id) return state
      const failedText = action.restore ? current.request.text : ''
      return update({
        request: undefined,
        error: action.error,
        draft: current.draft || failedText,
        unsent: current.draft && failedText ? failedText : undefined,
      })
    }
    case 'dismiss':
      return update({ error: undefined, unsent: undefined })
    case 'restore':
      return update({
        draft: [current.draft, current.unsent].filter(Boolean).join('\n'),
        error: undefined,
        unsent: undefined,
      })
    case 'delete': {
      const next = { ...state }
      delete next[cid]
      return next
    }
  }
}

export function currentApproval(items: Approval[] | undefined, cid: string, runId?: string) {
  if (!cid || !runId) return undefined
  return items?.find((item) => item.status === 'pending' && item.conversation_id === cid && item.run_id === runId)
}

export function shouldSend(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'isComposing' | 'keyCode' | 'repeat'>) {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229 && !event.repeat
}

export function loadPins(raw: string | null): string[] {
  try {
    const ids: unknown = JSON.parse(raw || '[]')
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}
