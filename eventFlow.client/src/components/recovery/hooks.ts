import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigation, useOutletContext, useRevalidator, useRouteLoaderData, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import type { Project } from '../../api/client'
import { getBatch, getItems } from '../../api/recovery'
import type { BatchDetail, Items } from '../../api/recovery'
import type { workspaceLoader } from '../../routes'
import { replayNotice, terminal, updateSearch } from '../../recovery'
import type { Query, View } from '../../recovery'
import { useApiError } from '../useApiError'

export function useRecoveryPage(view: View, query: Query) {
  const project = useOutletContext<Project>()
  const userId = useRouteLoaderData<typeof workspaceLoader>('workspace')!.user.userId
  const location = useLocation()
  const [, setSearch] = useSearchParams()
  const refresh = useRevalidator()
  const navigation = useNavigation()
  const busy = refresh.state !== 'idle' || navigation.state !== 'idle'
  const update = (changes: Partial<Query>) => setSearch(updateSearch(view, query, changes),
    { state: { ...location.state, returnKey: undefined } })
  return { project, id: project.projectId, userId, busy, location, update, reload: () => void refresh.revalidate() }
}

export function useRead<T>(load: (signal: AbortSignal) => Promise<T>, delay = 0) {
  const describe = useApiError()
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ load: typeof load; revision: number; data?: T; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(() => {
      load(signal).then(data => {
        if (!signal.aborted) setResult({ load, revision, data })
      }).catch(problem => {
        if (!signal.aborted) setResult({ load, revision, error: describe(problem) })
      })
    }, delay)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [describe, load, delay, revision])
  const current = result?.load === load && result.revision === revision ? result : undefined
  return { data: current?.data, error: current?.error, retry: () => setRevision(v => v + 1) }
}

type Snapshot = { detail: BatchDetail; items: Items }
export function useProgress(id: string, batchId: string, initial?: Snapshot, query?: Query) {
  const describe = useApiError()
  const [snapshot, setSnapshot] = useState<{ detail: BatchDetail; items?: Items } | undefined>(initial)
  const [previous, setPrevious] = useState(initial)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const retry = useCallback(() => setRevision(n => n + 1), [])
  if (initial !== previous) {
    setPrevious(initial)
    setSnapshot(initial)
    setError('')
  }
  useEffect(() => {
    if (query && !initial) return
    let timer = 0, failures = 0, stopped = false
    let current: AbortController | undefined
    function schedule(delay: number) {
      window.clearTimeout(timer)
      if (!document.hidden && !stopped) timer = window.setTimeout(poll, delay)
    }
    async function poll() {
      if (document.hidden || current || stopped) return
      current = new AbortController()
      const { signal } = current
      try {
        const [detail, items] = await Promise.all([getBatch(id, batchId, signal),
          query ? getItems(id, batchId, query, signal) : undefined])
        if (signal.aborted) return
        setSnapshot({ detail, items })
        setError('')
        failures = 0
        stopped = terminal(detail.batch.status) && (!items || items.counts.remaining === 0)
      } catch (problem) {
        if (signal.aborted) return
        failures++
        stopped = problem instanceof ApiError && [401, 403, 404].includes(problem.status)
        if (stopped) setSnapshot(undefined)
        setError(describe(problem))
      } finally {
        current = undefined
        if (!signal.aborted) schedule(Math.min(30000, 3000 * 2 ** failures))
      }
    }
    const focus = () => schedule(0)
    if (!initial || revision) schedule(0)
    else if (!terminal(initial.detail.batch.status) || initial.items.counts.remaining) schedule(3000)
    else return
    window.addEventListener('focus', focus)
    document.addEventListener('visibilitychange', focus)
    return () => {
      stopped = true
      current?.abort()
      window.clearTimeout(timer)
      window.removeEventListener('focus', focus)
      document.removeEventListener('visibilitychange', focus)
    }
  }, [id, batchId, describe, initial, query, revision])
  return { ...snapshot, error, retry }
}

// One in-flight command per dialog. An uncertain response can be retried with exactly the same key.
export function useReplayCommand() {
  const describe = useApiError()
  const controller = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ text: string; uncertain: boolean; refresh: boolean }>()
  useEffect(() => () => controller.current?.abort(), [])
  async function run<T>(request: (signal: AbortSignal) => Promise<T>, success: (data: T) => void, write = false) {
    if (controller.current) return
    const current = new AbortController()
    controller.current = current
    setBusy(true)
    setFailure(undefined)
    try {
      const result = await request(current.signal)
      if (!current.signal.aborted) success(result)
    } catch (problem) {
      if (current.signal.aborted) return
      const api = problem instanceof ApiError ? problem : null
      const disabled = replayNotice(api?.code)
      const uncertain = write && !disabled && (!api || api.status >= 500 || api.status === 408)
      const text = disabled ? disabled + ' No batch was created.' :
        uncertain ? 'The result is unknown. Retry this request with the same key or check replay history before starting again.'
          : describe(problem)
      setFailure({ text, uncertain, refresh: !!disabled || write && !!api && [403, 404, 409].includes(api.status) })
    } finally {
      controller.current = null
      if (!current.signal.aborted) setBusy(false)
    }
  }
  return { run, busy, failure, clear: () => setFailure(undefined) }
}
