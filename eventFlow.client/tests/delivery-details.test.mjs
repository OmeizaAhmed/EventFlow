import assert from 'node:assert/strict'
import test from 'node:test'
import { attemptTime, isUnreadDeadLetter, replayAccess, shouldMarkRead, timestamp } from '../src/delivery-details.ts'

const active = { isActive: true }
const developer = { ...active, role: 'Developer' }

test('shared read only applies to unread dead letters opened by event managers', () => {
  const unread = { status: 'DeadLetter', deadLetterReadAt: null }
  assert.equal(isUnreadDeadLetter(unread), true)
  for (const role of ['Owner', 'Admin', 'Developer', 'ReadOnly', null, 'Unknown']) {
    assert.equal(shouldMarkRead(role, unread), ['Owner', 'Admin', 'Developer'].includes(role))
    assert.equal(shouldMarkRead(role, { ...unread, deadLetterReadAt: '2026-12-23T11:00:00Z' }), false)
    assert.equal(shouldMarkRead(role, { status: 'Failed', deadLetterReadAt: null }), false)
  }
})

test('only owners, admins and developers can replay eligible deliveries', () => {
  for (const role of ['Owner', 'Admin', 'Developer', 'ReadOnly', null]) {
    for (const status of ['Delivered', 'DeadLetter', 'Failed', 'Processing', 'Queued', 'RetryScheduled', 'Unknown']) {
      const allowed = ['Owner', 'Admin', 'Developer'].includes(role) &&
        ['Delivered', 'DeadLetter', 'Failed'].includes(status)
      const access = replayAccess({ role, ...active }, status, active)
      assert.equal(access.visible, allowed, role + ' ' + status)
      assert.equal(access.reason, undefined)
    }
  }
})

test('inactive or unavailable resources block replay with an explanation', () => {
  assert.match(replayAccess({ ...developer, isActive: false }, 'Failed', active).reason, /project/)
  assert.match(replayAccess(developer, 'Failed', { isActive: false }).reason, /endpoint/)
  assert.match(replayAccess(developer, 'Delivered', null).reason, /verified/)
})

test('attempts use UTC, with dates when a retry crosses midnight', () => {
  const created = '2026-12-19T23:58:58Z'
  assert.equal(attemptTime('2026-12-20T00:59:30+01:00', created), '23:59:30')
  assert.equal(attemptTime('2026-12-20T00:01:15Z', created), '2026-12-20 00:01:15')
  assert.match(timestamp.format(new Date(created)), /23:58:58 UTC/)
})
