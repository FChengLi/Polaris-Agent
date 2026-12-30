const defaultRpcUrl = 'ws://127.0.0.1:8765/rpc'

export function projectQuery() {
  const id = new URLSearchParams(globalThis.location?.search).get('project')
  return id && id !== 'default' ? '?project=' + encodeURIComponent(id) : ''
}
export function rpcUrl(): string {
  return (import.meta.env.VITE_RPC_URL || defaultRpcUrl) + projectQuery()
}

// 从 WebSocket RPC 地址推导文件与截图下载接口使用的 HTTP 地址。
export function httpBaseUrl(value = rpcUrl()): string {
  const url = new URL(value)
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
  url.pathname = url.pathname.replace(/\/rpc\/?$/, '') || '/'
  url.search = ''
  url.hash = ''
  return url.toString().replace(/\/$/, '')
}

export function artifactContentUrl(id: string): string {
  return `${httpBaseUrl()}/artifacts/${encodeURIComponent(id)}/content${projectQuery()}`
}

export function computerScreenshotUrl(id: string): string {
  return `${httpBaseUrl()}/computer/screenshots/${encodeURIComponent(id)}.png${projectQuery()}`
}
