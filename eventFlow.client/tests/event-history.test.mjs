import assert from 'node:assert/strict'
import test from 'node:test'
import { eventParams, readEventQuery } from '../src/event-history.ts'

const read = search => readEventQuery(new URLSearchParams(search))

test('events default to the first page with 25 rows', () => {
  assert.deepEqual(read(''), { page: 1, pageSize: 25, eventType: '' })
  for (const size of [5, 10, 25, 50, 100]) {
    assert.equal(read('pageSize=' + size).pageSize, size)
  }
})

test('invalid pagination values cannot send an out-of-range event history request', () => {
  for (const page of ['-1', '0', '2.5', '4junk', 'not-a-number']) {
    assert.equal(read('page=' + page).page, 1)
  }
  assert.equal(read('page=1000001').page, 1000000)
  assert.equal(read('pageSize=101').pageSize, 25)
  assert.equal(read('pageSize=-5').pageSize, 25)
})

test('exact event types retain case and special characters when sharing or paging', () => {
  const type = 'Customer.updated+v2&test/1'
  const initial = read('pageSize=5&page=7')
  const filtered = readEventQuery(eventParams(initial, { eventType: ' ' + type + ' ' }))
  assert.deepEqual(filtered, { page: 1, pageSize: 5, eventType: type })
  const next = readEventQuery(eventParams(filtered, { page: 2 }))
  assert.deepEqual(next, { ...filtered, page: 2 })
})

test('resizing or clearing a filter starts at page one without losing unrelated settings', () => {
  const query = read('eventType=order.created&pageSize=50&page=3')
  assert.equal(eventParams(query, { pageSize: 25 }).toString(), 'eventType=order.created')
  assert.equal(eventParams(query, { eventType: '' }).toString(), 'pageSize=50')
  assert.equal(eventParams(query, { page: 1 }).toString(), 'eventType=order.created&pageSize=50')
  assert.equal(query.page, 3)
})
