import assert from 'node:assert/strict'
import test from 'node:test'
import { graceRemaining, keyDirectory, keyStatus, nextKeyUpdate } from '../src/key-directory.ts'

const now = Date.parse('2026-12-22T10:48:00Z')
const deadline = new Date(now + 42 * 60000).toISOString()
const live = { apiKeyId: 'a12042', keyPrefix: 'ef_live_abc', isLive: true, createdAt: '2026-12-22',
  revokedAt: null, isRevoked: false }
const testKey = { ...live, apiKeyId: '4beed3', isLive: false, keyPrefix: 'ef_test_123', createdAt: '2026-12-18' }
const rotating = { ...live, apiKeyId: 'fab322', keyPrefix: 'ef_live_def', revokedAt: deadline, createdAt: '2026-11-28' }
const revoked = { ...testKey, apiKeyId: 'ce3331', revokedAt: '2026-12-10', isRevoked: true, createdAt: '2026-11-10' }
const keys = [rotating, testKey, revoked, live]
const directory = (params = '', term = '', at = now) => keyDirectory(keys, term, new URLSearchParams(params), at)

test('uses server revocation and stops showing grace at the exact deadline', () => {
  assert.equal(keyStatus(live, now), 'Active')
  assert.equal(keyStatus(rotating, now), 'Grace period')
  assert.equal(keyStatus({ ...rotating, isRevoked: true }, now), 'Revoked')
  assert.equal(keyStatus(rotating, Date.parse(deadline)), 'Revoked')
  assert.equal(keyStatus({ ...revoked, isRevoked: false }, now), 'Revoked')
  assert.deepEqual(directory('status=Revoked', '', Date.parse(deadline)).rows, [rotating, revoked])
})

test('counts down and schedules the next change across multiple pending revocations', () => {
  assert.equal(graceRemaining(deadline, now), '42 minutes')
  assert.equal(graceRemaining(deadline, Date.parse(deadline) - 5000), '5 seconds')
  assert.equal(nextKeyUpdate(keys, now), 60000)
  assert.equal(nextKeyUpdate(keys, Date.parse(deadline) - 3500), 500)
  assert.equal(graceRemaining(deadline, Date.parse(deadline) - 500), '1 second')
  assert.equal(nextKeyUpdate([...keys, { ...rotating, revokedAt: new Date(now + 1000).toISOString() }], now), 1000)
  assert.equal(nextKeyUpdate(keys, Date.parse(deadline)), Infinity)
})

test('search by prefix or ID is case insensitive and tab counts respect status', () => {
  assert.deepEqual(directory('', ' EF_LIVE_ ').rows, [live, rotating])
  assert.deepEqual(directory('', 'BEE').rows, [testKey])
  const matches = directory('type=Test&status=Active')
  assert.deepEqual(matches.rows, [testKey])
  assert.deepEqual(matches.counts, { All: 2, Live: 1, Test: 1 })
  assert.deepEqual(directory('status=Grace+period').rows, [rotating])
})

test('sort order is local and unsupported filters fall back to the full list', () => {
  assert.deepEqual(directory('type=other&status=bad').rows, [live, testKey, rotating, revoked])
  assert.deepEqual(directory('type=Live&sort=oldest').rows, [rotating, live])
  assert.deepEqual(keys, [rotating, testKey, revoked, live])
})
