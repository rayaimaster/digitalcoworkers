import { useEffect, useRef, useCallback } from 'react'
import { useAuthStore } from '../stores/auth'

export function useWebSocket(sessionId: string, onMessage: (msg: Record<string, unknown>) => void) {
  const wsRef = useRef<WebSocket | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout>>()
  const { token } = useAuthStore()

  const connect = useCallback(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const host = (import.meta.env.VITE_WS_URL ?? `${protocol}//${window.location.host}`)
    const url = `${host}/api/v1/ws?sessionId=${sessionId}&token=${token ?? ''}`
    const ws = new WebSocket(url)
    ws.onmessage = (e) => {
      try { onMessage(JSON.parse(e.data)) } catch { /* ignore */ }
    }
    ws.onclose = () => { timerRef.current = setTimeout(connect, 3000) }
    ws.onerror = () => ws.close()
    wsRef.current = ws
  }, [sessionId, token, onMessage])

  useEffect(() => {
    if (!sessionId) return
    connect()
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      wsRef.current?.close()
    }
  }, [connect, sessionId])

  const send = (payload: Record<string, unknown>) => wsRef.current?.send(JSON.stringify(payload))
  return { send }
}
