import { describe, expect, it } from 'vitest'
import { currentApproval, loadPins, sessionsReducer, shouldSend, type Sessions } from './chatState'
import type { Approval, TraceEvent } from './types'

function event(cid: string, run: string, type: string, delta?: string) {
  const event: TraceEvent = {
    event_id: run + type,
    conversation_id: cid,
    run_id: run,
    event_time: '',
    sequence: 1,
    type,
    delta,
  }
  return { type: 'event' as const, cid, event }
}

describe('conversation state', () => {
  it('preserves the next draft and other conversations when a send settles', () => {
    let sessions: Sessions = {}
    sessions = sessionsReducer(sessions, { type: 'mode', cid: '', mode: 'plan' })
    sessions = sessionsReducer(sessions, { type: 'started', cid: 'a', id: 1, text: 'first', fromWelcome: true })
    sessions = sessionsReducer(sessions, { type: 'edit', cid: 'a', draft: 'second' })
    sessions = sessionsReducer(sessions, { type: 'edit', cid: 'b', draft: 'next' })
    const before = sessions.b
    sessions = sessionsReducer(sessions, { type: 'settled', cid: 'a', id: 1 })
    expect(sessions.a).toMatchObject({ mode: 'plan', draft: 'second', request: undefined })
    expect(sessions.b).toBe(before)
    expect(sessions.b).toMatchObject({ mode: 'normal', draft: 'next' })
    expect(sessions['']).toBeUndefined()
  })

  it('ignores stale responses and offers to restore a failed submission without replacing newer input', () => {
    let sessions = sessionsReducer({}, { type: 'started', cid: 'a', id: 2, text: 'first', fromWelcome: false })
    sessions = sessionsReducer(sessions, { type: 'edit', cid: 'a', draft: 'second' })
    expect(sessionsReducer(sessions, { type: 'settled', cid: 'a', id: 1 })).toBe(sessions)
    sessions = sessionsReducer(sessions, { type: 'settled', cid: 'a', id: 2, error: 'offline', restore: true })
    expect(sessions.a).toMatchObject({ draft: 'second', unsent: 'first' })
    sessions = sessionsReducer(sessions, { type: 'restore', cid: 'a' })
    expect(sessions.a.draft).toBe('second\nfirst')
    expect(sessionsReducer(sessions, { type: 'delete', cid: 'a' })).toEqual({})
  })

  it('routes concurrent streams, ignores late deltas and clears live state on disconnect', () => {
    let sessions = sessionsReducer({}, event('a', '1', 'agent_started'))
    sessions = sessionsReducer(sessions, event('b', '2', 'agent_started'))
    sessions = sessionsReducer(sessions, event('a', '1', 'assistant_delta', 'A'))
    sessions = sessionsReducer(sessions, event('b', '2', 'assistant_delta', 'B'))
    expect(sessions.a.live?.content).toBe('A')
    expect(sessions.b.live?.content).toBe('B')
    expect(sessionsReducer(sessions, event('b', '1', 'assistant_delta', 'A'))).toBe(sessions)
    sessions = sessionsReducer(sessions, { type: 'stopped', cid: 'a', runId: '1' })
    expect(sessionsReducer(sessions, event('a', '1', 'assistant_delta', 'A'))).toBe(sessions)
    expect(sessions.a.live).toBeNull()
    expect(sessions.b.live?.content).toBe('B')
    expect(sessionsReducer(sessions, { type: 'disconnected' }).b.live).toBeNull()
  })

  it('requires both the selected conversation and its active run to display an approval', () => {
    const approval: Approval = {
      id: 'p',
      conversation_id: 'a',
      run_id: '1',
      status: 'pending',
      tool_name: 'write_file',
      arguments: {},
      reason: 'write',
      created_at: '',
    }
    expect(currentApproval([approval], 'a', '1')).toBe(approval)
    expect(currentApproval([approval], 'a')).toBeUndefined()
    expect(currentApproval([approval], 'b', '1')).toBeUndefined()
    expect(currentApproval([approval], 'a', '2')).toBeUndefined()
    expect(currentApproval([{ ...approval, conversation_id: null }], 'a', '1')).toBeUndefined()
    expect(currentApproval([{ ...approval, status: 'cancelled' }], 'a', '1')).toBeUndefined()
  })

  it('does not submit on IME confirmation, repeat, or Shift+Enter', () => {
    const enter = { key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13, repeat: false }
    expect(shouldSend(enter)).toBe(true)
    for (const change of [{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }, { repeat: true }]) {
      expect(shouldSend({ ...enter, ...change })).toBe(false)
    }
  })

  it('tolerates damaged pin preferences', () => {
    expect(loadPins('bad')).toEqual([])
    expect(loadPins('{"id":1}')).toEqual([])
    expect(loadPins('["a", 1, null]')).toEqual(['a'])
  })
})
