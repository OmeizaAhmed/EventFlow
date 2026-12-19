import test from 'node:test'
import assert from 'node:assert/strict'
import { canManageSetup, consistentTotals, nextSetupStep, showSetup } from '../src/overview-model.ts'

test('only owners and admins can manage keys, endpoints and subscriptions', () => {
  for (const role of ['Owner', 'Admin']) assert.equal(canManageSetup(role), true)
  for (const role of ['Developer', 'ReadOnly', null, 'unknown']) assert.equal(canManageSetup(role), false)
})

test('a delivery breakdown needs a positive total and complete matching counts', () => {
  assert.equal(consistentTotals(1200, [1080, 24, 24, 36, 24, 12]), true)
  assert.equal(consistentTotals(1, [0, 0, 1, 0, 0, 0]), true)
  assert.equal(consistentTotals(0, [0, 0]), false)
  assert.equal(consistentTotals(undefined, [1, 2]), false)
  assert.equal(consistentTotals(3, [1, 2, undefined]), false)
  assert.equal(consistentTotals(3, [1, 3]), false)
  assert.equal(consistentTotals(3, [-1, 4]), false)
})

test('setup remains visible after publishing until the first delivery succeeds', () => {
  assert.equal(showSetup(0, 0), true)
  assert.equal(showSetup(1, 0), true)
  assert.equal(showSetup(15, 1), false)
  assert.equal(showSetup(undefined, 0), false)
  assert.equal(showSetup(2, undefined), false)
})

test('resumes the first unfinished setup step even after an early publish', () => {
  const progress = { liveKey: false, endpoint: false, subscription: false, published: false }
  assert.equal(nextSetupStep(progress, true), 'key')
  progress.liveKey = true
  assert.equal(nextSetupStep(progress, true), 'endpoint')
  progress.endpoint = true
  assert.equal(nextSetupStep(progress, true), 'subscription')
  assert.equal(nextSetupStep({ ...progress, published: true }, true), 'subscription')
  progress.subscription = true
  assert.equal(nextSetupStep(progress, true), 'publish')
  progress.published = true
  assert.equal(nextSetupStep(progress, true), 'verify')
})

test('members without management access skip privileged steps', () => {
  const progress = { liveKey: undefined, endpoint: true, subscription: undefined, published: false }
  assert.equal(nextSetupStep(progress, false), 'publish')
  assert.equal(nextSetupStep({ ...progress, published: true }, false), 'verify')
})
