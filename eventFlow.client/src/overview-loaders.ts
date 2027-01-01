import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router-dom'
import { ApiError, authorized } from './api/client'
import { deliveryPath, getEvent, listEvents, listDeliveries, listEndpoints, replayDelivery } from './api/overview'
import { listMembers } from './api/members'
import { getEndpoint } from './api/endpoints'
import { endpointView } from './endpoint-details'
import { readDeliveryQuery, statuses, validId } from './delivery-history'
import type { Attempt, DeliveryDetail, Page } from './api/overview'
import { guarded } from './routes'
import { loadIncidents } from './replay-loaders'
import { defaultPageSize, eventTypeLimit, readEventQuery, readPaging } from './event-history'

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
    const [events, endpoints] = await Promise.all([
      query.eventType.length > eventTypeLimit ? null : listEvents(id, signal, query),
      optional(listEndpoints(id, signal)),
    ])
    return { query, events, endpoints }
  })
}

export function eventDetailsLoader({ params, request }: LoaderFunctionArgs) {
  const id = params.projectId!
  const eventId = params.eventId!
  const { signal } = request
  const { page } = readEventQuery(new URL(request.url).searchParams)
  return guarded(request, async () => {
    const [event, deliveries, endpoints] = await Promise.all([
      getEvent(id, eventId, signal),
      optional(listDeliveries(id, signal, { eventId, page: String(page), pageSize: String(defaultPageSize) })),
      optional(listEndpoints(id, signal)),
    ])
    return { event, deliveries, endpoints }
  })
}

export function membersLoader({ params, request }: LoaderFunctionArgs) {
  const id = params.projectId!
  return guarded(request, async () => {
    const roster = await optional(listMembers(id, request.signal))
    return { members: roster?.members }
  })
}

export function endpointsLoader({ params, request }: LoaderFunctionArgs) {
  const id = params.projectId!
  return guarded(request, async () => {
    return { endpoints: await optional(listEndpoints(id, request.signal)) }
  })
}

export function endpointDetailsLoader({ params, request }: LoaderFunctionArgs) {
  const id = params.projectId!
  const endpointId = params.endpointId!
  const { signal } = request
  const { tab, query, invalid, filters } = endpointView(new URL(request.url).searchParams, endpointId)
  return guarded(request, async () => {
    if (!validId(endpointId)) throw new ApiError(404, 'Endpoint unavailable')
    const [endpoint, deliveries] = await Promise.all([
      getEndpoint(id, endpointId, signal),
      filters ? optional(listDeliveries(id, signal, filters)) : null,
    ])
    return { endpoint, tab, query, invalid, deliveries }
  })
}

export function deliveriesLoader({ params, request }: LoaderFunctionArgs) {
  const id = params.projectId!
  const { signal } = request
  const search = new URL(request.url).searchParams
  const query = readDeliveryQuery(search)
  const { status, eventId, endpointId, page, pageSize } = query
  const invalid = !validId(eventId) || !validId(endpointId) || (!!search.get('status') && !status)
  const filters = { ...(eventId && { eventId }), ...(endpointId && { endpointId }) }
  return guarded(request, async () => {
    if (status === 'DeadLetter') return { query, incidents: await loadIncidents(id, request, search) }
    const results = invalid ? null : optional(listDeliveries(id, signal, {
      ...filters, ...(status && { status }), page: String(page), pageSize: String(pageSize),
    }))
    // The list API supplies counts. Reuse the current page for its own status.
    const scoped = !!(eventId || endpointId)
    async function count(group: typeof status, projectWide = false) {
      if (invalid) return undefined
      if (group === status && !(projectWide && scoped)) return (await results)?.totalCount
      const response = await optional(listDeliveries(id, signal, {
        ...(!projectWide && filters), ...(group && { status: group }), pageSize: '1',
      }))
      return response?.totalCount
    }
    const [deliveries, endpoints, groups, total] = await Promise.all([
      results,
      optional(listEndpoints(id, signal)),
      Promise.all(statuses.map(async status => ({ status, count: await count(status) }))),
      count('', true),
    ])
    return { query, invalid, deliveries, endpoints, groups, total }
  })
}

export function deliveryDetailsLoader({ params, request }: LoaderFunctionArgs) {
  const id = params.projectId!
  const { signal } = request
  const search = new URL(request.url).searchParams
  return guarded(request, async () => {
    const path = deliveryPath(id, params.deliveryId!)
    const detail = await authorized<DeliveryDetail>(path, { signal })
    // Attempts are returned oldest first. Open the page containing the latest result.
    const page = search.has('page') ? readPaging(search).page :
      Math.max(1, Math.ceil(detail.delivery.attemptCount / defaultPageSize))
    const [attempts, endpoint] = await Promise.all([
      optional(authorized<Page<Attempt>>(path + '/attempts?page=' + page + '&pageSize=' + defaultPageSize, { signal })),
      optional(getEndpoint(id, detail.delivery.endpointId, signal)),
    ])
    return { detail, attempts, endpoint }
  })
}

export function replayAction({ params, request }: ActionFunctionArgs) {
  return guarded(request, async () => {
    try {
      const replay = await replayDelivery(params.projectId!, params.deliveryId!, request.signal)
      return { deliveryId: replay.deliveryId }
    } catch (error) {
      if (request.signal.aborted || (error instanceof ApiError && error.status === 401)) throw error
      if (error instanceof ApiError && error.status < 500) return { error: error.message }
      return { error: 'Replay could not be confirmed. Check Deliveries before trying again to avoid duplicates.' }
    }
  })
}
