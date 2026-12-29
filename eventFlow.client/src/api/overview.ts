import { authorized, jsonPost, request } from './client'
import type { EventQuery } from '../event-history'

export type Page<T> = { items: T[]; totalCount: number; page: number; pageSize: number }
export type EventRow = { eventId: string; eventType: string; deliveryCount: number; createdAt: string }
export type EventDetail = EventRow & { projectId: string; payload: string }
export type Delivery = {
  deliveryId: string
  eventId: string
  eventType: string
  endpointId: string
  status: string
  createdAt: string
  replayOfDeliveryId: string | null
  nextRetryAt: string | null
  attemptCount: number
  deadLetterReadAt: string | null
  deadLetterReadBy: string | null
}
export type Endpoint = { endpointId: string; url: string; description: string; isActive: boolean; createdAt: string }
export type DeliveryDetail = { delivery: Delivery; endpointUrl: string; payload: string }
export type Attempt = {
  deliveryAttemptId: string
  attemptNumber: number
  attemptedAt: string
  succeeded: boolean
  httpStatusCode: number | null
  durationMilliseconds: number
  errorMessage: string | null
  responseBody: string | null
}
export const projectBase = (id: string) => '/projects/' + encodeURIComponent(id)

export const deliveryPath = (projectId: string, deliveryId: string) =>
  projectBase(projectId) + '/deliveries/' + encodeURIComponent(deliveryId)

export const getUnreadDeadLetters = (projectId: string, signal: AbortSignal) =>
  authorized<{ unreadCount: number }>(projectBase(projectId) + '/dead-letters/unread-count', { signal })

export const markDeadLetterRead = (projectId: string, deliveryId: string, signal: AbortSignal) =>
  authorized<{ unreadCount: number }>(deliveryPath(projectId, deliveryId) + '/read', { method: 'PUT', signal })

export const markAllDeadLettersRead = (projectId: string, signal: AbortSignal) =>
  authorized<{ unreadCount: number }>(projectBase(projectId) + '/dead-letters/read', { method: 'PUT', signal })

export const replayDelivery = (projectId: string, deliveryId: string, signal: AbortSignal) =>
  authorized<Delivery>(deliveryPath(projectId, deliveryId) + '/replay', { method: 'POST', signal })

export const getEvent = (projectId: string, eventId: string, signal: AbortSignal) =>
  authorized<EventDetail>(projectBase(projectId) + '/events/' + encodeURIComponent(eventId), { signal })

export function listEvents(id: string, signal: AbortSignal, options: Partial<EventQuery> = {}) {
  const { page = 1, pageSize = 5, eventType } = options
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (eventType) query.set('eventType', eventType)
  return authorized<Page<EventRow>>(projectBase(id) + '/events?' + query, { signal })
}
export function listDeliveries(id: string, signal: AbortSignal, filters: Record<string, string> = {}) {
  const query = new URLSearchParams({ pageSize: '5', ...filters })
  return authorized<Page<Delivery>>(projectBase(id) + '/deliveries?' + query, { signal })
}
export const listEndpoints = (id: string, signal: AbortSignal) =>
  authorized<Endpoint[]>(projectBase(id) + '/endpoints', { signal })

export type Subscription = { subscriptionId: string; eventType: string; createdAt: string }
export const endpointPath = (id: string, endpoint: string) =>
  projectBase(id) + '/endpoints/' + encodeURIComponent(endpoint)

export const listSubscriptions = (id: string, endpoint: string, signal: AbortSignal) =>
  authorized<Subscription[]>(endpointPath(id, endpoint) + '/subscriptions', { signal })

export async function hasSubscription(id: string, endpoints: Endpoint[], signal: AbortSignal) {
  // Subscriptions are scoped to one endpoint. Stop at the first usable match.
  for (const endpoint of endpoints) {
    if (!endpoint.isActive) continue
    const subscriptions = await listSubscriptions(id, endpoint.endpointId, signal)
    if (subscriptions.length) return true
  }
  return false
}

export const createEndpoint = (id: string, url: string, description: string) =>
  authorized<Endpoint & { signingSecret: string }>(
    projectBase(id) + '/endpoints',
    jsonPost({ url, description }),
  )
export const subscribe = (id: string, endpoint: string, eventType: string) =>
  authorized<Subscription>(
    endpointPath(id, endpoint) + '/subscriptions',
    jsonPost({ eventType }),
  )

export async function publish(
  id: string,
  eventType: string,
  raw: string,
  apiKey: string,
  idempotency: string,
) {
  // Preserve large JSON numbers exactly as entered.
  JSON.parse(raw)
  await request(projectBase(id) + '/events', {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey, 'Idempotency-Key': idempotency },
    body: '{"eventType":' + JSON.stringify(eventType) + ',"payload":' + raw + '}',
  })
}

export function destination(row: Delivery, endpoints: Endpoint[]) {
  const endpoint = endpoints.find((e) => e.endpointId === row.endpointId)
  return endpoint ? endpointName(endpoint) : row.endpointId.slice(0, 8)
}

export function endpointName(endpoint: Endpoint) {
  if (endpoint.description) return endpoint.description
  try {
    return new URL(endpoint.url).host || endpoint.endpointId.slice(0, 8)
  } catch {
    return endpoint.endpointId.slice(0, 8)
  }
}
