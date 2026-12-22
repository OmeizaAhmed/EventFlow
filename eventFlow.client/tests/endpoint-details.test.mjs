import assert from 'node:assert/strict'
import test from 'node:test'
import { endpointDeliveryParams, endpointView, visibleTabs } from '../src/endpoint-details.ts'
import { canManageSetup } from '../src/overview-model.ts'

const id = 'a17b4c82-4fab-4c37-a89b-c4e608fcaac1'
const eventId = 'c436f31f-5970-44d1-8d8e-9c579912bf3e'
const view = search => endpointView(new URLSearchParams(search), id)

test('only managers have access to subscriptions and settings', () => {
  for (const role of ['Owner', 'Admin'])
    assert.deepEqual(visibleTabs(canManageSetup(role)), ['Overview', 'Subscriptions', 'Deliveries', 'Settings'])
  for (const role of ['Developer', 'ReadOnly', null])
    assert.deepEqual(visibleTabs(canManageSetup(role)), ['Overview', 'Deliveries'])
})

test('overview activity ignores stale filters and always reads the latest five for this endpoint', () => {
  for (const tab of ['', 'overview', 'unknown']) {
    const result = view('tab=' + tab + '&status=Inactive&page=3&eventId=bad&endpointId=other')
    assert.equal(result.tab, 'Overview')
    assert.deepEqual(result.filters, { endpointId: id, page: '1', pageSize: '5' })
  }
})

test('subscription and settings tabs skip history and invalid filters never query the API', () => {
  for (const tab of ['subscriptions', 'settings']) assert.equal(view('tab=' + tab).filters, null)
  for (const filter of ['status=Unknown', 'eventId=bad']) {
    const result = view('tab=deliveries&' + filter)
    assert.equal(result.invalid, true)
    assert.equal(result.filters, null)
  }
})

test('delivery pages retain the endpoint and event filters and reset on status or size change', () => {
  const result = view('tab=deliveries&status=Failed&endpointId=other&pageSize=10&page=2&eventId=' + eventId)
  assert.deepEqual(result.filters, { endpointId: id, status: 'Failed', pageSize: '10', page: '2', eventId })
  const next = changes => endpointDeliveryParams(result.query, changes)
  assert.equal(next({ page: 3 }).has('endpointId'), false)
  assert.deepEqual(endpointView(next({ page: 3 }), id).filters, { ...result.filters, page: '3' })
  assert.equal(next({ status: 'Delivered' }).has('page'), false)
  assert.equal(next({ pageSize: 50 }).has('page'), false)
  assert.equal(next({ status: '', eventId: '' }).get('tab'), 'deliveries')
})
