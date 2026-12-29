import { createContext, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ApiError } from '../api/client'
import type { Project } from '../api/client'
import { getUnreadDeadLetters, markDeadLetterRead } from '../api/overview'
import type { Delivery } from '../api/overview'
import { shouldMarkRead } from '../delivery-details'
import { useApiError } from './useApiError'

export const DeadLetterContext = createContext<{
  count: number | undefined
  updateCount: (count: number) => void
} | null>(null)

export function useDeadLetters(project?: Project, delivery?: Delivery) {
  const { key } = useLocation()
  const describeError = useApiError()
  const [badge, setBadge] = useState<{ projectId: string; count: number }>()
  const [failure, setFailure] = useState<{ delivery: Delivery; message: string }>()
  const [retry, setRetry] = useState(0)
  const revision = useRef(0)

  useEffect(() => {
    if (!project) return
    const { projectId, role } = project
    const controller = new AbortController()
    const { signal } = controller
    // Only a visible detail view can automatically record a read. Polls only refresh the badge.
    let pending = delivery && shouldMarkRead(role, delivery) ? delivery : undefined
    let loading = false
    async function refresh() {
      if (document.hidden || loading || signal.aborted) return
      loading = true
      const startedAt = revision.current
      const target = pending
      pending = undefined
      try {
        if (target) {
          try {
            const { unreadCount } = await markDeadLetterRead(projectId, target.deliveryId, signal)
            if (signal.aborted) return
            setBadge({ projectId, count: unreadCount })
            setFailure(undefined)
            return
          } catch (error) {
            if (signal.aborted) return
            if (error instanceof ApiError && error.status === 401) throw error
            // A failed write on a direct link still needs an authoritative badge count.
            setFailure({ delivery: target, message: describeError(error) })
          }
        }
        const { unreadCount } = await getUnreadDeadLetters(projectId, signal)
        if (!signal.aborted && revision.current === startedAt) setBadge({ projectId, count: unreadCount })
      } catch (error) {
        if (signal.aborted || revision.current !== startedAt) return
        describeError(error)
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) setBadge(undefined)
      } finally {
        loading = false
      }
    }

    void refresh()
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [project, delivery, key, retry, describeError])

  return {
    count: badge && badge.projectId === project?.projectId ? badge.count : undefined,
    updateCount: (count: number) => {
      // Ignore any badge poll started before the bulk update completed.
      revision.current++
      if (project) setBadge({ projectId: project.projectId, count })
    },
    error: failure && failure.delivery === delivery ? failure.message : undefined,
    retry: () => {
      setFailure(undefined)
      setRetry(value => value + 1)
    },
  }
}
