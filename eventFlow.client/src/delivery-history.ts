import { defaultPageSize, readPaging } from './event-history.ts'

export const statuses = [
  'Delivered', 'Queued', 'Processing', 'RetryScheduled', 'Failed', 'DeadLetter',
] as const

export type DeliveryQuery = {
  status: typeof statuses[number] | ''
  eventId: string
  endpointId: string
  page: number
  pageSize: number
}

export function validId(value: string) {
  return !value || /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(value)
}

export function readDeliveryQuery(params: URLSearchParams): DeliveryQuery {
  return {
    ...readPaging(params),
    status: statuses.find(status => status === params.get('status')) ?? '',
    eventId: params.get('eventId')?.trim() ?? '',
    endpointId: params.get('endpointId')?.trim().toLowerCase() ?? '',
  }
}

export function deliveryParams(current: DeliveryQuery, changes: Partial<DeliveryQuery>) {
  const next = { ...current, ...changes }
  const params = new URLSearchParams()
  for (const key of ['status', 'eventId', 'endpointId'] as const) {
    if (next[key].trim()) params.set(key, next[key].trim())
  }
  if (next.pageSize !== defaultPageSize) params.set('pageSize', String(next.pageSize))
  if (next.page > 1 && next.pageSize === current.pageSize && next.status === current.status &&
      next.eventId === current.eventId && next.endpointId === current.endpointId)
    params.set('page', String(next.page))
  return params
}
