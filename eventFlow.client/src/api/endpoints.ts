import { authorized, authorizedNoContent, jsonPost } from './client'
import { endpointPath } from './overview'
import type { Endpoint, Subscription } from './overview'

export const getEndpoint = (projectId: string, endpointId: string, signal: AbortSignal) =>
  authorized<Endpoint>(endpointPath(projectId, endpointId), { signal })

export function editEndpoint(projectId: string, endpointId: string, url: string, description: string) {
  return authorized<Endpoint>(endpointPath(projectId, endpointId), {
    ...jsonPost({ url, description }), method: 'PUT',
  })
}

export function setEndpointActive(projectId: string, endpointId: string, active: boolean) {
  return authorizedNoContent(endpointPath(projectId, endpointId) + (active ? '/activate' : '/deactivate'),
    { method: 'POST' })
}

export function deleteEndpoint(projectId: string, endpointId: string) {
  return authorizedNoContent(endpointPath(projectId, endpointId), { method: 'DELETE' })
}

const subscriptionPath = (projectId: string, endpointId: string, subscriptionId: string) =>
  endpointPath(projectId, endpointId) + '/subscriptions/' + encodeURIComponent(subscriptionId)

export function editSubscription(projectId: string, endpointId: string, subscriptionId: string, eventType: string) {
  return authorized<Subscription>(subscriptionPath(projectId, endpointId, subscriptionId), {
    ...jsonPost({ eventType }), method: 'PUT',
  })
}

export function removeSubscription(projectId: string, endpointId: string, subscriptionId: string) {
  return authorizedNoContent(subscriptionPath(projectId, endpointId, subscriptionId), { method: 'DELETE' })
}
