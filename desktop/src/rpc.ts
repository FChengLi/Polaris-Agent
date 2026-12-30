import { rpcUrl } from './apiConfig'

export type NotificationHandler = (params: any) => void

export class RpcError extends Error {
  constructor(
    public code: number,
    message: string,
    public data?: unknown,
  ) {
    super(message)
  }
}

export class RpcClient {
  private socket: WebSocket | null = null
  private sequence = 0
  private pending = new Map<
    number,
    { resolve(value: any): void; reject(reason: any): void; timer: number; socket: WebSocket }
  >()
  private handlers = new Map<string, Set<NotificationHandler>>()
  private reconnect?: number
  status: 'connecting' | 'connected' | 'offline' = 'offline'
  onStatus?: (status: RpcClient['status']) => void

  connect() {
    if (this.socket && this.socket.readyState <= WebSocket.OPEN) return
    this.status = 'connecting'
    this.onStatus?.(this.status)
    const socket = new WebSocket(rpcUrl())
    this.socket = socket
    socket.onopen = () => {
      if (socket !== this.socket) return
      this.status = 'connected'
      this.onStatus?.(this.status)
    }
    socket.onmessage = (event) => {
      if (socket !== this.socket) return
      let msg: any
      try {
        msg = JSON.parse(event.data)
      } catch {
        return
      }
      if (msg.id !== undefined && msg.id !== null) {
        const item = this.pending.get(msg.id)
        if (!item || item.socket !== socket) return
        this.pending.delete(msg.id)
        window.clearTimeout(item.timer)
        msg.error
          ? item.reject(new RpcError(msg.error.code, msg.error.message, msg.error.data))
          : item.resolve(msg.result)
      } else if (msg.method) this.handlers.get(msg.method)?.forEach((handler) => handler(msg.params))
    }
    socket.onclose = () => {
      for (const [id, item] of this.pending) {
        if (item.socket !== socket) continue
        window.clearTimeout(item.timer)
        item.reject(new Error('本地连接已断开，请检查运行记录后再试。'))
        this.pending.delete(id)
      }
      if (socket !== this.socket) return
      this.status = 'offline'
      this.onStatus?.(this.status)
      if (this.reconnect) window.clearTimeout(this.reconnect)
      this.reconnect = window.setTimeout(() => this.connect(), 1500)
    }
  }
  async call<T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    this.connect()
    // Calls made during startup share the pending socket instead of failing
    // immediately; the short wait gives the Host time to come online.
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      await new Promise<void>((resolve, reject) => {
        const started = Date.now()
        const timer = window.setInterval(() => {
          if (this.socket?.readyState === WebSocket.OPEN) {
            clearInterval(timer)
            resolve()
          } else if (Date.now() - started > 6000) {
            clearInterval(timer)
            reject(new Error('无法连接 Polaris-Agent Host'))
          }
        }, 80)
      })
    }
    const id = ++this.sequence
    return new Promise<T>((resolve, reject) => {
      // A run may wait for tool approval, so it needs a longer RPC timeout.
      const timeout = method === 'conversation.send' || method === 'run.recover' ? 30 * 60_000 : 30_000
      const timer = window.setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`${method} 请求超时，请检查 Host 状态后重试。`))
      }, timeout)
      const socket = this.socket!
      this.pending.set(id, { resolve, reject, timer, socket })
      try {
        socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
      } catch (error) {
        this.pending.delete(id)
        window.clearTimeout(timer)
        reject(error)
      }
    })
  }
  on(method: string, handler: NotificationHandler) {
    if (!this.handlers.has(method)) this.handlers.set(method, new Set())
    this.handlers.get(method)!.add(handler)
    return () => {
      this.handlers.get(method)?.delete(handler)
    }
  }
}

export const rpc = new RpcClient()
