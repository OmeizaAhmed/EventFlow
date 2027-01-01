import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freezeWindow, previewBody, readRecovery, replayNotice, terminal, totalText, updateSearch } from '../src/recovery.ts'

test('rollout notices distinguish preview, rollback, disabled workers and paused dispatch', () => {
  assert.match(replayNotice('bulk_replay_disabled'), /preview only/)
  assert.match(replayNotice('replay_preview_disabled'), /previews and bulk replays are disabled/)
  assert.match(replayNotice('replay_workers_disabled'), /workers are disabled/)
  assert.match(replayNotice('replay_dispatch_paused'), /Outstanding deliveries will wait/)
  assert.equal(replayNotice(null), '')
  assert.equal(replayNotice('unknown'), '')
})

const endpointId = '4398db9a-aac9-492c-ae01-e2962c019042'
const eventId = '9bfa4634-3551-4c6b-97b9-147b62a334f2'
const read = (params, view = 'incidents') => readRecovery(view, new URLSearchParams(params))
const wire = value => JSON.parse(JSON.stringify(value))

test('dead-letter URLs preserve incoming delivery filters and reset paging on changes', () => {
  const { query, invalid } = read({ status: 'DeadLetter', endpointId, eventId, page: 4 })
  assert.equal(invalid, false)
  assert.deepEqual(query, { eventId, endpointId, page: 4, pageSize: 5 })
  const next = updateSearch('incidents', query, { recovery: 'ReplayFailed' })
  assert.equal(next.get('status'), 'DeadLetter')
  assert.deepEqual(read(next).query, { ...query, page: 1, recovery: 'ReplayFailed' })
})

test('a resolved window keeps server precision in pagination and across-page preview', () => {
  const { query } = read({ endpointId, eventId, timeField: 'createdAt', eventType: 'order.paid',
    recovery: 'Unresolved', direction: 'asc', range: '3h', pageSize: '25' })
  const bounds = { from: '2026-10-10T01:00:00.123456Z', before: '2026-10-10T04:00:00.123456Z' }
  const fixed = freezeWindow(query, bounds)
  const next = read(updateSearch('incidents', fixed, { page: 2 })).query
  assert.equal(next.page, 2)
  assert.equal(next.pageSize, 25)
  assert.deepEqual(wire(previewBody(next, 'Slow')), { ...bounds, endpointId, eventId, recovery: 'Unresolved',
    eventType: 'order.paid', timeField: 'createdAt', speed: 'Slow' })
  assert.equal(query.range, '3h')
})

test('malformed or ambiguous filters cannot silently broaden a replay', () => {
  for (const bad of ['range=3h&before=abc', 'range=constructor', 'from=bad&before=worse', 'range=3h&range=7d',
    'eventType=', 'endpointId=foo', 'eventId=foo', 'recovery=All', 'timeField=unknown', 'eventTypo=order']) {
    assert.ok(read(bad).invalid, bad)
  }
  assert.ok(read('outcome=Running', 'items').invalid)
  assert.ok(read('status=DeadLetter', 'history').invalid)
})

test('history and item filters are independent of the dead-letter selection', () => {
  const { query, invalid } = read({ endpointId, startedFrom: '2026-02-12T00:00:00Z', status: 'PartialSuccess' }, 'history')
  assert.equal(invalid, false)
  assert.equal(updateSearch('history', query, { direction: 'asc' }).get('status'), 'PartialSuccess')
  assert.equal(read('outcome=Failed', 'items').query.outcome, 'Failed')
  assert.equal(read('outcome=Remaining', 'items').invalid, false)
})

test('follow-ups send only the parent and speed, regular previews omit empty constraints', () => {
  const scope = { endpointId, range: '3h', eventType: '', eventId: '' }
  assert.deepEqual(wire(previewBody(scope, 'Standard')), { endpointId, range: '3h', speed: 'Standard', timeField: 'deadLetteredAt' })
  assert.deepEqual(wire(previewBody(scope, 'Fast', eventId)), { parentBatchId: eventId, speed: 'Fast' })
})

test('blocked batches continue polling and all terminal outcomes stop', () => {
  for (const value of ['Blocked', 'Running', 'Queued']) assert.equal(terminal(value), false)
  for (const value of ['Completed', 'PartialSuccess', 'Failed', 'Skipped']) assert.equal(terminal(value), true)
  assert.equal(totalText(1, 'failed delivery'), '1 failed delivery')
  assert.equal(totalText(3, 'failed delivery'), '3 failed deliveries')
})
