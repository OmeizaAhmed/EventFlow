import { useEffect, useState } from 'react'
import type { Endpoint } from '../api/overview'
import { useApiError } from './useApiError'

type Read<T> = (projectId: string, endpointId: string, signal: AbortSignal) => Promise<T>

export function useEndpointResource<T>(projectId: string, endpoint: Endpoint, read: Read<T>) {
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState<{ endpoint: Endpoint; version: number; data?: T; error?: string }>()
  const describeError = useApiError()
  useEffect(() => {
    const controller = new AbortController()
    read(projectId, endpoint.endpointId, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ endpoint, version, data })
    }).catch(error => {
      if (controller.signal.aborted) return
      setResult({ endpoint, version, error: describeError(error) })
    })
    return () => controller.abort()
  }, [projectId, endpoint, read, version, describeError])
  const current = result?.endpoint === endpoint && result.version === version ? result : undefined
  return { data: current?.data, error: current?.error, retry: () => setVersion(v => v + 1) }
}
