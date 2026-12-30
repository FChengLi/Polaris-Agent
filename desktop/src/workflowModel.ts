export function buildSteps(value: string, isolated: boolean) {
  const tasks = value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  if (tasks.length === 0 || tasks.length > 6) throw Error('每行一个任务，请填写 1 至 6 行')
  const steps = tasks.flatMap((prompt, i) => {
    const id = '任务 ' + (i + 1),
      check = '检查 ' + (i + 1)
    return [
      { id, kind: 'agent', prompt, isolated, needs: isolated || !i ? [] : ['任务 ' + i, '检查 ' + i] },
      { id: check, kind: 'verify', needs: [id] },
    ]
  })
  return [...steps, { id: '人工复核', kind: 'gate', needs: tasks.map((_, i) => '检查 ' + (i + 1)) }]
}

export function localPreview(raw: string) {
  const url = new URL(raw)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password
  )
    throw Error('仅允许本机 HTTP 或 HTTPS 地址')
  return url.href
}

export function reference(path: string, content: string, line: number) {
  const lines = content.split(/\r?\n/)
  const start = Math.max(1, Math.min(lines.length, Math.floor(line) || 1))
  const quote = lines
    .slice(start - 1, start + 19)
    .join('\n')
    .slice(0, 3000)
  return path + '#L' + start + '–L' + (start + quote.split('\n').length - 1) + '\n' + quote + '\n'
}
