import assert from 'node:assert/strict'
import test from 'node:test'
import { initials, profileChanges, profileProjects } from '../src/profile.ts'

const user = { firstName: 'Élodie', lastName: 'Davis', email: 'ed@example.com', roles: ['User'] }

test('profile updates include only changed names and keep accents and internal spaces', () => {
  const draft = { ...user, firstName: '  Élodie  Rose ', email: 'other@example.com' }
  assert.deepEqual(profileChanges(user, draft), { changes: { firstName: 'Élodie  Rose' }, errors: {}, canSave: true })
  assert.deepEqual(profileChanges(user, { ...user, lastName: 'López' }).changes, { lastName: 'López' })
  assert.equal(initials(user), 'ÉD')
})

test('unchanged names and surrounding whitespace alone do not submit a patch', () => {
  assert.equal(profileChanges(user, user).canSave, false)
  assert.equal(profileChanges(user, { ...user, lastName: ' Davis ' }).canSave, false)
})

test('invalid names block the whole update and the length limit applies before trimming', () => {
  for (const firstName of ['', '   ', 'a\0b', ' ' + 'a'.repeat(50)]) {
    const result = profileChanges(user, { firstName, lastName: 'New' })
    assert.ok(result.errors.firstName)
    assert.equal(result.canSave, false)
  }
  assert.equal(profileChanges(user, { firstName: 'A'.repeat(50), lastName: 'New' }).canSave, true)
  assert.ok(profileChanges(user, { ...user, lastName: ' ' }).errors.lastName)
})

test('profile projects pin the current workspace once and preserve directory order', () => {
  const projects = ['a1', 'b2', 'c3'].map(projectId => ({ projectId }))
  const current = { projectId: 'B2', role: 'Owner' }
  assert.deepEqual(profileProjects(projects, current), [current, projects[0], projects[2]])
  const other = { projectId: 'd4' }
  assert.deepEqual(profileProjects(projects, other), [other, ...projects.slice(0, 2)])
  assert.deepEqual(profileProjects(projects), projects)
  assert.deepEqual(profileProjects([]), [])
})
