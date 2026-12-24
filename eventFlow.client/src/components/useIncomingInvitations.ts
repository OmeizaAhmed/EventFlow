import { useCallback, useEffect, useRef, useState } from 'react'
import { incomingInvitations } from '../api/members'
import type { IncomingInvitation } from '../api/members'
import { useApiError } from './useApiError'

export function useIncomingInvitations() {
  const [items, setItems] = useState<IncomingInvitation[]>()
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now)
  const current = useRef<AbortController | null>(null)
  const describeError = useApiError()

  const refresh = useCallback(async () => {
    current.current?.abort()
    if (document.hidden) return
    const controller = new AbortController()
    current.current = controller
    try {
      const result = await incomingInvitations(controller.signal)
      if (controller.signal.aborted) return
      setItems(result.invitations)
      setError('')
    } catch (problem) {
      if (!controller.signal.aborted) setError(describeError(problem))
    } finally {
      if (!controller.signal.aborted) {
        setNow(Date.now())
        current.current = null
      }
    }
  }, [describeError])

  useEffect(() => {
    const poll = () => { if (!document.hidden && !current.current) void refresh() }
    const initial = window.setTimeout(poll, 0)
    const interval = window.setInterval(poll, 30_000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', poll)
    return () => {
      current.current?.abort()
      window.clearTimeout(initial)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', poll)
    }
  }, [refresh])

  const pending = items?.filter(item => Date.parse(item.expiresAt) > now)
  const nextExpiry = pending?.reduce((next, item) => Math.min(next, Date.parse(item.expiresAt)), Infinity)
  useEffect(() => {
    if (!nextExpiry || !Number.isFinite(nextExpiry)) return
    const timeout = window.setTimeout(() => setNow(Date.now()), Math.max(0, nextExpiry - Date.now()))
    return () => window.clearTimeout(timeout)
  }, [nextExpiry])

  function resolve(id: string) {
    // Discard any pre-decision response before updating the badge.
    setItems(previous => previous?.filter(item => item.invitationId !== id))
    void refresh()
  }

  return { pending, now, error, refresh, resolve }
}
