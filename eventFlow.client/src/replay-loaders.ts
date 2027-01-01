import type { LoaderFunctionArgs } from 'react-router-dom'
import { ApiError } from './api/client'
import { getIncidents, getBatch, getHistory, getItems } from './api/recovery'
import { guarded, message } from './routes'
import { validId } from './delivery-history'
import { readRecovery } from './recovery'

async function read<T>(request: Request, load: () => Promise<T>) {
  try { return { data: await load(), error: '' } }
  catch (error) {
    if (request.signal.aborted || error instanceof ApiError && [401, 403, 404].includes(error.status)) throw error
    return { data: null, error: message(error) }
  }
}

export async function loadIncidents(id: string, request: Request, search: URLSearchParams) {
  const { query, invalid } = readRecovery('incidents', search)
  const result = invalid ? { data: null, error: 'Check the incident filters or clear them to start again.' }
    : await read(request, () => getIncidents(id, query, request.signal))
  return { query, ...result }
}

export function historyLoader({ params, request }: LoaderFunctionArgs) {
  return guarded(request, async () => {
    const { query, invalid } = readRecovery('history', new URL(request.url).searchParams)
    const result = invalid ? { data: null, error: 'Check the history filters or clear them to start again.' }
      : await read(request, () => getHistory(params.projectId!, query, request.signal))
    return { query, ...result }
  })
}

export function batchLoader({ params, request }: LoaderFunctionArgs) {
  return guarded(request, async () => {
    const id = params.projectId!, batchId = params.batchId!
    if (!validId(batchId)) throw new ApiError(404, 'Batch unavailable.')
    const { query, invalid } = readRecovery('items', new URL(request.url).searchParams)
    const result = invalid ? { data: null, error: 'Check the outcome filter or reset this view.' }
      : await read(request, async () => {
        const [detail, items] = await Promise.all([
          getBatch(id, batchId, request.signal), getItems(id, batchId, query, request.signal),
        ])
        return { detail, items }
      })
    return { query, batchId, ...result }
  })
}
