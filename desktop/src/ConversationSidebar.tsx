import { projectQuery } from './apiConfig'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Brain,
  ChevronDown,
  Ellipsis,
  FileOutput,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Search,
  ShieldCheck,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react'
import type { View } from './App'
import type { Approval, Conversation, Run } from './types'
import type { ChatController } from './useConversations'
import { loadPins } from './chatState'
import { rpc } from './rpc'

type Props = {
  chat: ChatController
  view: View
  navigate(view: View): void
  openChat(cid: string): void
  running: Run[]
  approvals: Approval[]
  drawer: boolean
  close(): void
}
const pinKey = 'koreagent:pinned-conversations' + projectQuery()

function shortDate(value: string) {
  const date = new Date(value)
  const today = date.toDateString() === new Date().toDateString()
  return today
    ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

export default function ConversationSidebar({
  chat,
  view,
  openChat,
  navigate,
  running,
  approvals,
  drawer,
  close,
}: Props) {
  const [term, setTerm] = useState('')
  const [query, setQuery] = useState('')
  const [pins, setPins] = useState(() => loadPins(localStorage.getItem(pinKey)))
  const [more, setMore] = useState('')
  const [editing, setEditing] = useState('')
  const [collapsed, setCollapsed] = useState(false)
  const sidebar = useRef<HTMLElement>(null)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(term.trim()), 180)
    return () => clearTimeout(timer)
  }, [term])
  useEffect(() => {
    if (!drawer) return
    const previous = document.activeElement as HTMLElement
    sidebar.current?.querySelector('button')?.focus()
    const media = matchMedia('(min-width: 861px)')
    media.addEventListener('change', close)
    return () => {
      media.removeEventListener('change', close)
      previous?.focus()
    }
  }, [drawer, close])
  const conversations = useQuery({
    queryKey: ['conversations', query],
    queryFn: () =>
      rpc
        .call<{ conversations: Conversation[] }>('conversation.list', { query, limit: 200 })
        .then((res) => res.conversations),
  })
  const items = conversations.data ?? []
  const pinned = items.filter((item) => pins.includes(item.id))
  const recent = items.filter((item) => !pins.includes(item.id))
  function pin(id: string) {
    const next = pins.includes(id) ? pins.filter((key) => key !== id) : [...pins, id]
    setPins(next)
    localStorage.setItem(pinKey, JSON.stringify(next))
    setMore('')
  }
  function open(id: string) {
    setMore('')
    setEditing('')
    openChat(id)
  }
  function row(item: Conversation) {
    const { id, title } = item
    const session = chat.sessions[id]
    const busy = !!(session?.request || session?.live || running.some((run) => run.conversation_id === id))
    const waiting = approvals.some((approval) => approval.conversation_id === id)
    const saved = pins.includes(id)
    const Icon = waiting ? ShieldCheck : saved ? Pin : MessageSquare
    const meta = waiting ? '待审批' : busy ? '运行中' : session?.draft ? '草稿' : ''
    return (
      <div
        className="history-item"
        key={id}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && (more || editing)) {
            e.stopPropagation()
            setEditing('')
            setMore('')
          }
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setMore((current) => (current === id ? '' : current))
        }}
      >
        {editing === id ? (
          <form
            onSubmit={async (event) => {
              event.preventDefault()
              const value = String(new FormData(event.currentTarget).get('title')).trim()
              if (value && (await chat.rename(id, value))) setEditing('')
            }}
          >
            <input autoFocus name="title" aria-label="会话标题" maxLength={120} defaultValue={title} required />
            <button type="submit">保存</button>
            <button type="button" aria-label="取消重命名" onClick={() => setEditing('')}>
              <X size={14} />
            </button>
          </form>
        ) : (
          <>
            <div className="history-line" data-selected={id === chat.selected && view === 'chat'}>
              <button
                className="history-link"
                aria-current={id === chat.selected && view === 'chat' ? 'true' : undefined}
                title={title}
                onClick={() => open(id)}
              >
                <Icon size={16} />
                <span>{title}</span>
                {meta ? (
                  <small>{meta}</small>
                ) : (
                  <time dateTime={item.updated_at}>{shortDate(item.updated_at)}</time>
                )}
              </button>
              <button
                className="more-button"
                aria-label={'管理会话 ' + title}
                aria-expanded={more === id}
                onClick={() => setMore(more === id ? '' : id)}
              >
                <Ellipsis size={17} />
              </button>
            </div>
            {more === id && (
              <div className="history-tools">
                <button onClick={() => pin(id)}>
                  {saved ? <PinOff size={14} /> : <Pin size={14} />}
                  {saved ? '取消置顶' : '置顶'}
                </button>
                <button
                  onClick={() => {
                    setMore('')
                    setEditing(id)
                  }}
                >
                  <Pencil size={14} />
                  重命名
                </button>
                <button
                  aria-label="删除会话"
                  className="danger"
                  disabled={busy}
                  onClick={async () => {
                    if ((await chat.remove(item)) && saved) pin(id)
                  }}
                >
                  <Trash2 size={14} />
                  删除
                </button>
              </div>
            )}
          </>
        )}
      </div>
    )
  }
  return (
    <>
      {drawer && <button className="history-scrim" aria-label="关闭会话列表" tabIndex={-1} onClick={close} />}
      <aside
        className={'history-rail' + (drawer ? ' is-open' : '')}
        aria-label="会话列表"
        ref={sidebar}
        onKeyDown={(event) => {
          if (!drawer || event.key !== 'Tab') return
          const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:enabled,input'))
          if (event.shiftKey && document.activeElement === controls[0]) {
            event.preventDefault()
            controls.at(-1)?.focus()
          } else if (!event.shiftKey && document.activeElement === controls.at(-1)) {
            event.preventDefault()
            controls[0].focus()
          }
        }}
      >
        <div className="rail-links">
          <button
            className="new-chat"
            onClick={() => {
              setTerm('')
              open('')
            }}
          >
            <SquarePen size={18} />
            新建会话{chat.sessions['']?.draft && <small>草稿</small>}
          </button>
          <button aria-current={view === 'memory' ? 'page' : undefined} onClick={() => navigate('memory')}>
            <Brain size={18} />
            记忆与任务
          </button>
          <button aria-current={view === 'artifacts' ? 'page' : undefined} onClick={() => navigate('artifacts')}>
            <FileOutput size={18} />
            交付物
          </button>
        </div>
        <div className="history-filter">
          <Search size={16} />
          <input
            aria-label="搜索会话"
            placeholder="搜索标题和聊天内容"
            value={term}
            onChange={(event) => {
              setTerm(event.target.value)
              setCollapsed(false)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && term) {
                event.stopPropagation()
                setTerm('')
              }
            }}
          />
          {term && (
            <button aria-label="清空搜索" onClick={() => setTerm('')}>
              <X size={15} />
            </button>
          )}
        </div>
        <div className="history-scroll" key={query}>
          {pinned.length > 0 && (
            <>
              <h2>已置顶</h2>
              {pinned.map(row)}
            </>
          )}
          <button className="history-heading" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
            {query ? '搜索结果' : '最近会话'}
            <small>{recent.length}</small>
            <ChevronDown size={14} />
          </button>
          {!collapsed &&
            (conversations.isError ? (
              <div className="rail-hint" role="alert">
                加载失败 <button onClick={() => conversations.refetch()}>重试</button>
              </div>
            ) : conversations.isLoading ? (
              <p className="rail-hint">正在读取会话…</p>
            ) : recent.length ? (
              recent.map(row)
            ) : (
              <p className="rail-hint">
                {query
                  ? pinned.length
                    ? '没有其他匹配的会话'
                    : '没有找到匹配的会话'
                  : '发送首条消息后，会话会保存在这里。'}
              </p>
            ))}
        </div>
      </aside>
    </>
  )
}
