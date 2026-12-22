import { deliveryParams, readDeliveryQuery, validId } from './delivery-history.ts'
import type { DeliveryQuery } from './delivery-history.ts'

const endpointTabs = ['Overview', 'Subscriptions', 'Deliveries', 'Settings'] as const

export function visibleTabs(manage: boolean) {
  return endpointTabs.filter(tab => manage || tab === 'Overview' || tab === 'Deliveries')
}

export function endpointView(search: URLSearchParams, endpointId: string) {
  const tab = endpointTabs.find(name => name.toLowerCase() === search.get('tab')) ?? 'Overview'
  // Only the route can set the destination. Directory and delivery filters are separate.
  const params = new URLSearchParams(tab === 'Deliveries' ? search : undefined)
  params.delete('endpointId')
  const query = readDeliveryQuery(params)
  const { eventId, status, page, pageSize } = query
  const invalid = tab === 'Deliveries' && (!validId(eventId) || (!!search.get('status') && !status))
  const filters = invalid || tab === 'Subscriptions' || tab === 'Settings' ? null : {
    endpointId, ...(eventId && { eventId }), ...(status && { status }),
    page: String(page), pageSize: tab === 'Overview' ? '5' : String(pageSize),
  }
  return { tab, query, invalid, filters }
}

export function endpointDeliveryParams(query: DeliveryQuery, changes: Partial<DeliveryQuery>) {
  const params = deliveryParams(query, changes)
  params.delete('endpointId')
  params.set('tab', 'deliveries')
  return params
}
