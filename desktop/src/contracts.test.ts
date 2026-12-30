import { afterEach, describe, expect, it, vi } from 'vitest'
import { RpcClient, RpcError } from './rpc'

afterEach(() => vi.unstubAllGlobals())

describe('RPC protocol', () => {
  it('keeps new requests alive when an older socket closes after reconnect', async () => {
    const sockets: FakeSocket[] = []
    class FakeSocket {
      static OPEN = 1
      readyState = 1
      onopen!: () => void
      onclose!: () => void
      onmessage!: (event: { data: string }) => void
      send = vi.fn()
      constructor() { sockets.push(this) }
    }
    vi.stubGlobal('WebSocket', FakeSocket)
    vi.stubGlobal('window', globalThis)
    const client = new RpcClient()
    const old = client.call('conversation.send')
    const rejected = expect(old).rejects.toThrow('连接已断开')
    sockets[0].readyState = 2
    const current = client.call('conversation.list')
    sockets[1].onopen()
    sockets[0].onclose()
    await rejected
    expect(client.status).toBe('connected')
    const { id } = JSON.parse(sockets[1].send.mock.calls[0][0])
    sockets[1].onmessage({ data: JSON.stringify({ id, result: 'ready' }) })
    await expect(current).resolves.toBe('ready')
  })

  it('preserves structured errors', () => {
    const error = new RpcError(-32000, 'missing', { id: 'x' })
    expect(error.code).toBe(-32000)
    expect(error.message).toBe('missing')
    expect(error.data).toEqual({ id: 'x' })
  })
})
