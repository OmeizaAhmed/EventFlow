import type { LoaderFunctionArgs } from 'react-router-dom'
import { ApiError, authorized } from './api/client'
import { listEvents, listDeliveries, listEndpoints, projectBase, statuses } from './api/overview'
import type { Attempt, DeliveryDetail, EventRow, Page } from './api/overview'
import { guarded } from './routes'
import { eventTypeLimit, readEventQuery } from './event-history'

// Keep successful sections usable when an independent read fails.
async function optional<T>(read: Promise<T>) {
  try {
    return await read
  } catch (error) {
    if (
      (error instanceof ApiError && [401, 403].includes(error.status)) ||
      (error instanceof DOMException && error.name === 'AbortError')
    )
      throw error
    return null
  }
}

export function overviewLoader({ params, request }: LoaderFunctionArgs) {
  const id = params.projectId!
  const signal = request.signal
  return guarded(request, async () => {
    const [events, deliveries, endpoints, groups] = await Promise.all([
      optional(listEvents(id, signal)),
      optional(listDeliveries(id, signal)),
      optional(listEndpoints(id, signal)),
      Promise.all(
        statuses.map(async (status) => ({
          status,
          result: await optional(
            listDeliveries(id, signal, {
              status,
              pageSize: ['DeadLetter', 'Failed'].includes(status) ? '5' : '1',
            }),
          ),
        })),
      ),
    ])
    return { events, deliveries, endpoints, groups }
  })
}

export function eventsLoader({ params, request }: LoaderFunctionArgs) {
  const id = params.projectId!
  const { signal } = request
  const query = readEventQuery(new URL(request.url).searchParams)
  return guarded(request, async () => {
    const [events, endpoints, deadLetters] = await Promise.all([
      query.eventType.length > eventTypeLimit ? null : listEvents(id, signal, query),
      optional(listEndpoints(id, signal)),
      optional(listDeliveries(id, signal, { status: 'DeadLetter', pageSize: '1' })),
    ])
    return { query, events, endpoints, deadLetters: deadLetters?.totalCount }
  })
}

export function monitoringLoader({ params, request }: LoaderFunctionArgs) {
  const id = params.projectId!
  const base = projectBase(id)
  const { signal } = request
  const url = new URL(request.url)
  const page = Math.max(1, Math.min(1000000, Number.parseInt(url.searchParams.get('page') ?? '', 10) || 1))
  return guarded(request, async () => {
    if (params.deliveryId) {
      const path = base + '/deliveries/' + encodeURIComponent(params.deliveryId)
      const [detail, attempts] = await Promise.all([
        authorized<DeliveryDetail>(path, { signal }),
        authorized<Page<Attempt>>(path + '/attempts?page=' + page, { signal }),
      ])
      return { kind: 'delivery' as const, detail, attempts }
    }
    if (params.eventId) {
      const [event, deliveries, endpoints] = await Promise.all([
        authorized<EventRow & { payload: string }>(base + '/events/' + encodeURIComponent(params.eventId), {
          signal,
        }),
        listDeliveries(id, signal, { eventId: params.eventId, page: String(page), pageSize: '25' }),
        optional(listEndpoints(id, signal)),
      ])
      return { kind: 'event' as const, event, deliveries, endpoints }
    }
    const status = url.searchParams.get('status')
    const [deliveries, endpoints] = await Promise.all([
      listDeliveries(id, signal, {
        page: String(page),
        pageSize: '25',
        ...(status ? { status } : {}),
      }),
      optional(listEndpoints(id, signal)),
    ])
    return { kind: 'deliveries' as const, deliveries, endpoints }
  })
}
