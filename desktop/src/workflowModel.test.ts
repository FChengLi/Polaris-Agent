import { describe, expect, it } from 'vitest'
import { sessionsReducer } from './chatState'
import { buildSteps, localPreview, reference } from './workflowModel'

describe('Windows workbench', () => {
  it('keeps engine selection in its own conversation', () => {
    const draft = sessionsReducer({}, { type: 'engine', cid: '', engine: 'codex' })
    const first = sessionsReducer(draft, { type: 'started', cid: 'a', id: 1, text: 'hello', fromWelcome: true })
    const second = sessionsReducer(first, { type: 'engine', cid: 'b', engine: 'claude' })
    expect(second.a.engine).toBe('codex')
    expect(second.b.engine).toBe('claude')
    expect(second['']).toBeUndefined()
  })
  it('limits local preview to loopback web servers', () => {
    for (const raw of [
      'file:///C:/temp',
      'http://localhost@evil.example',
      'https://example.org',
      'javascript:alert(0)',
    ])
      expect(() => localPreview(raw)).toThrow()
    expect(localPreview('http://localhost:8080')).toBe('http://localhost:8080/')
  })
  it('quotes only bounded lines of the selected file', () => {
    expect(reference('中文.txt', 'foo\r\nbar', 2)).toBe('中文.txt#L2–L2\nbar\n')
    expect(reference('a', 'x\n'.repeat(50), 0)).toContain('L1–L20')
  })
  it('chains verification before dependent writes', () => {
    const steps = buildSteps('one\ntwo', false)
    expect(steps[2].needs).toEqual(['任务 1', '检查 1'])
    expect(steps.at(-1)?.needs).toEqual(['检查 1', '检查 2'])
    expect(buildSteps('one\ntwo', true)[2].needs).toEqual([])
    expect(() => buildSteps('   ', true)).toThrow()
  })
})
