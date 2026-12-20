import assert from 'node:assert/strict'
import test from 'node:test'
import { deliveryParams, readDeliveryQuery, statuses, validId } from '../src/delivery-history.ts'

const read = search => readDeliveryQuery(new URLSearchParams(search))
const eventId = 'f7a21c90-b92c-44f1-8941-8638d2568f84'
const endpointId = 'ab2c78ef-ec1c-4389-a156-4222ee8cb424'

test('deliveries use bounded pagination and start with all statuses', () => {
  assert.deepEqual(read(''), { page: 1, pageSize: 25, eventId: '', endpointId: '', status: '' })
  assert.equal(read('page=-1&pageSize=500').pageSize, 25)
  assert.equal(read('page=3.1').page, 1)
  assert.equal(read('page=1000001').page, 1_000_000)
  assert.equal(read('status=unknown').status, '')
})

test('each status can be combined with both IDs and shared across pages', () => {
  for (const status of statuses) {
    const query = { status, eventId, endpointId, pageSize: 5, page: 1 }
    const next = deliveryParams(query, { page: 2 })
    assert.deepEqual(readDeliveryQuery(next), { ...query, page: 2 })
  }
  assert.equal(deliveryParams(read(''), { status: 'DeadLetter' }).toString(), 'status=DeadLetter')
})

test('changing a filter or page size resets pagination and keeps other filters', () => {
  const current = { eventId, endpointId, status: 'RetryScheduled', pageSize: 10, page: 4 }
  for (const change of [{ status: 'Failed' }, { endpointId: '' }, { eventId: '' }, { pageSize: 50 }]) {
    assert.deepEqual(readDeliveryQuery(deliveryParams(current, change)), { ...current, ...change, page: 1 })
  }
  assert.equal(deliveryParams(current, { status: '', eventId: '', endpointId: '', pageSize: 25 }).toString(), '')
})

test('ID filters accept full GUIDs, normalize pasted whitespace and reject short display IDs', () => {
  assert.equal(validId(''), true)
  assert.equal(validId(eventId.toUpperCase()), true)
  assert.equal(validId(endpointId.slice(0, 8)), false)
  assert.equal(validId('x' + eventId.slice(1)), false)
  const parsed = read('eventId=+' + eventId + '+&endpointId=' + endpointId.toUpperCase())
  assert.equal(parsed.eventId, eventId)
  assert.equal(parsed.endpointId, endpointId)
})
