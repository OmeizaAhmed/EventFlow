import assert from 'node:assert/strict'
import test from 'node:test'
import { projectNameError, projectPermissions } from '../src/project-settings.ts'

test('only owners transfer ownership, while admins can also change project status', () => {
  assert.deepEqual(projectPermissions('Owner'), { rename: true, changeStatus: true, transferOwnership: true })
  assert.deepEqual(projectPermissions('Admin'), { rename: true, changeStatus: true, transferOwnership: false })
})

test('developers may rename, and read-only or unrecognized roles have no settings actions', () => {
  assert.deepEqual(projectPermissions('Developer'), { rename: true, changeStatus: false, transferOwnership: false })
  for (const role of ['ReadOnly', null, 'unknown']) {
    assert.deepEqual(projectPermissions(role), { rename: false, changeStatus: false, transferOwnership: false })
  }
})

test('project names must be nonblank and fit within the database limit', () => {
  assert.ok(projectNameError(''))
  assert.ok(projectNameError('   '))
  assert.equal(projectNameError('EventFlow Sandbox'), undefined)
  assert.equal(projectNameError('x'.repeat(200)), undefined)
  assert.ok(projectNameError('x'.repeat(201)))
})
