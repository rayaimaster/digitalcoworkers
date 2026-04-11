import { useState, useRef, useEffect, useCallback } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Send, Zap, AlertCircle, ThumbsUp, ThumbsDown, RefreshCw } from 'lucide-react'
import { useWebSocket } from '../hooks/useWebSocket'
import { api } from '../services/api'
import toast from 'react-hot-toast'

interface ChatMsg {
  id: string; role: 'user' | 'assistant' | 'tool' | 'system'
  content: string; toolName?: string; createdAt?: string; pending?: boolean
}

function toChatMessages(rawMessages: unknown): ChatMsg[] {
  if (!Array.isArray(rawMessages)) return []

  return rawMessages.flatMap((item, index) => {
    const msg = item as Record<string, unknown>
    const role = msg.role
    const content = msg.content as Record<string, unknown> | undefined
    const createdAt = msg.createdAt

    if (
      role !== 'user' &&
      role !== 'assistant' &&
      role !== 'tool' &&
      role !== 'system'
    ) {
      return []
    }

    return [{
      id: String(msg.id ?? `msg-${index}`),
      role,
      content: String(content?.text ?? ''),
      toolName: typeof msg.toolName === 'string' ? msg.toolName : undefined,
      createdAt: typeof createdAt === 'string' ? createdAt : undefined,
    }]
  })
}

function formatTime(iso?: string) {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function msgBubble(role: string, content: string, toolName?: string, pending?: boolean) {
  const base = 'max-w-xl rounded-2xl px-4 py-3 text-sm leading-relaxed'
  if (role === 'user') {
    return `bg-brand-600 text-white rounded-br-sm ml-auto`
  }
  if (role === 'tool') {
    return `bg-orange-50 dark:bg-orange-900/20 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800`
  }
  if (role === 'system') {
    return `bg-gray-100 dark:bg-dark-700 text-gray-500 dark:text-gray-400 italic text-center w-full`
  }
  return `bg-gray-100 dark:bg-dark-700 text-gray-900 dark:text-gray-100 rounded-bl-sm mr-auto ${pending ? 'opacity-70' : ''}`
}

export function ChatPage() {
  const navigate = useNavigate()
  const params = useParams<{ id?: string }>()
  const [searchParams] = useSearchParams()
  const sessionId = params.id ?? searchParams.get('id') ?? ''
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [sending, setSending] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages])

  useEffect(() => {
    let cancelled = false

    if (!sessionId) {
      return () => {
        cancelled = true
      }
    }

    api.getSession(sessionId)
      .then((res) => {
        if (cancelled) return
        const session = res.data as { messages?: unknown }
        const hydrated = toChatMessages(session.messages)
        setMessages(hydrated.length
          ? hydrated
          : [{ id: 'sys-0', role: 'system', content: 'EntClaw AI connected. How can I help you today?' }])
      })
      .catch(() => {
        if (cancelled) return
        setMessages((current) => current.length
          ? current
          : [{ id: 'sys-0', role: 'system', content: 'EntClaw AI connected. How can I help you today?' }])
      })

    return () => {
      cancelled = true
    }
  }, [sessionId])

  const handleWS = useCallback((msg: Record<string, unknown>) => {
    const type = msg.type as string
    const p = (msg.payload ?? {}) as Record<string, unknown>
    if (type === 'connected') {
      setMessages((current) => current.length
        ? current
        : [{ id: 'sys-0', role: 'system', content: 'EntClaw AI connected. How can I help you today?' }])
    }
    else if (type === 'agent.thinking') {
      setMessages(m => [...m.filter(x => x.id !== 'thinking'), { id: 'thinking', role: 'assistant', content: 'Thinking…', pending: true }])
    }
    else if (type === 'agent.stream') {
      setMessages((current) => {
        const token = String(p.token ?? '')
        const hasThinking = current.some((item) => item.id === 'thinking')
        if (!hasThinking) {
          return [...current, { id: 'thinking', role: 'assistant', content: token, pending: true }]
        }
        return current.map((item) => item.id === 'thinking'
          ? { ...item, content: item.content + token }
          : item)
      })
    }
    else if (type === 'agent.tool_call') {
      setMessages(m => [...m, { id: `tool-${Date.now()}`, role: 'tool', content: `🔧 Calling: ${String(p.tool)}`, toolName: String(p.tool) }])
    }
    else if (type === 'agent.done') {
      const message = String(p.message ?? '')
      setMessages((current) => {
        const hasThinking = current.some((item) => item.id === 'thinking')
        if (!hasThinking) {
          const lastMessage = current[current.length - 1]
          if (lastMessage?.role === 'assistant' && lastMessage.content === message) {
            return current
          }
          return [...current, {
            id: `assistant-${Date.now()}`,
            role: 'assistant',
            content: message,
            createdAt: new Date().toISOString(),
          }]
        }
        return current.map((item) => item.id === 'thinking'
          ? { ...item, content: message, pending: false, createdAt: new Date().toISOString() }
          : item)
      })
    }
    else if (type === 'session.updated' && p.state === 'awaiting_human') {
      setMessages((current) => {
        const notice = 'This case has been escalated to a human IT agent.'
        if (current.some((item) => item.role === 'system' && item.content === notice)) {
          return current
        }
        return [...current, { id: `system-${Date.now()}`, role: 'system', content: notice, createdAt: new Date().toISOString() }]
      })
    }
    else if (type === 'error') {
      const error = String(p.error ?? msg.error ?? 'Error')
      toast.error(error)
      setMessages(m => m.map(x => x.id === 'thinking' ? { ...x, content: '❌ Sorry, I encountered an error. Please try again.', pending: false } : x))
    }
  }, [])

  const { send: wsSend } = useWebSocket(sessionId, handleWS)

  const sendMessage = async (text: string) => {
    const userMessageId = `user-${Date.now()}`
    setMessages(m => [...m, { id: userMessageId, role: 'user' as const, content: text, createdAt: new Date().toISOString() }])
    setSending(true)
    try {
      if (sessionId) {
        wsSend({ type: 'message.send', text })
      } else {
        const res = await api.sendMessage({ text, tenantId: 'default' })
        navigate(`/sessions/${res.sessionId}`, { replace: true })
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to send')
      setMessages(m => m.filter(x => x.id !== userMessageId))
    } finally {
      setSending(false)
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!input.trim() || sending) return
    const text = input.trim()
    setInput('')
    sendMessage(text)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(e) }
  }

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden bg-white dark:bg-dark-900">
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-dark-800 flex-shrink-0">
        <div className="w-8 h-8 rounded-full bg-brand-100 dark:bg-brand-900 flex items-center justify-center">
          <Zap className="w-4 h-4 text-brand-600 dark:text-brand-300" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-gray-900 dark:text-white">EntClaw AI</div>
          <div className="text-xs text-green-500 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse inline-block" />
            Online — {sessionId ? `Session: ${sessionId.slice(0, 8)}…` : 'New conversation'}
          </div>
        </div>
        {sessionId && (
          <button onClick={() => api.escalateSession(sessionId).then(() => toast.success('Escalated!'))}
            className="btn-danger flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5" /> Escalate
          </button>
        )}
      </div>

      {/* Messages */}
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
        {messages.map(msg => (
          <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={msgBubble(msg.role, msg.content, msg.toolName, msg.pending)} style={{ maxWidth: '70%' }}>
              <p className="whitespace-pre-wrap">{msg.content}</p>
              {msg.createdAt && (
                <p className="text-[10px] mt-1 opacity-60 text-right">{formatTime(msg.createdAt)}</p>
              )}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Quick actions */}
      {messages.length === 1 && !messages[0]?.pending && (
        <div className="px-6 pb-2 flex flex-wrap gap-2">
          {['Password reset', 'VPN not working', 'Software install request', 'Account access issue'].map(q => (
            <button key={q} onClick={() => sendMessage(q)}
              className="text-xs px-3 py-1.5 rounded-full border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors">
              {q}
            </button>
          ))}
        </div>
      )}

      {/* Input */}
      <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-dark-800 flex-shrink-0">
        <form onSubmit={handleSubmit} className="flex items-end gap-3">
          <div className="flex-1 relative">
            <textarea
              ref={inputRef} value={input} onChange={e => setInput(e.target.value)} onKeyDown={handleKeyDown}
              placeholder="Describe your IT issue… (Enter to send, Shift+Enter for new line)"
              className="input resize-none pr-12 min-h-[44px] max-h-40"
              rows={1} style={{ height: 'auto' }}
              onInput={e => {
                const t = e.currentTarget
                t.style.height = 'auto'
                t.style.height = Math.min(t.scrollHeight, 160) + 'px'
              }}
            />
          </div>
          <button type="submit" disabled={!input.trim() || sending}
            className="btn-primary flex-shrink-0 px-4 py-2 flex items-center gap-2">
            {sending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>
        <p className="text-xs text-gray-400 mt-2 text-center">
          EntClaw AI may make mistakes. Escalate to a human agent for critical issues.
        </p>
      </div>
    </div>
  )
}
