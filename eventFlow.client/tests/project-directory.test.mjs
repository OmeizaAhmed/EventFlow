import { test } from 'node:test'
import assert from 'node:assert/strict'
import { projectDirectory, roleLabel } from '../src/project-directory.ts'

const projects = [
  { projectId: 'a58e612a-6208', name: 'Order sync', role: 'Developer', isActive: false, createdAt: '2026-02-10T12:00:00Z' },
  { projectId: 'b341012f-cbde', name: 'Orders', role: 'Developer', isActive: true, createdAt: '2026-02-10T12:30:00Z' },
  { projectId: 'cb63090a-9412', name: 'Alerts', role: 'ReadOnly', isActive: true, createdAt: '2026-01-03T09:00:00Z' },
]

const list = search => projectDirectory(projects, new URLSearchParams(search))

test('sorts by time in both directions without changing the loader data', () => {
  const original = [...projects]
  assert.deepEqual(list('').rows, [original[1], original[0], original[2]])
  assert.deepEqual(list('sort=oldest').rows, [original[2], original[0], original[1]])
  assert.deepEqual(projects, original)
})

test('combines name, role and status while keeping the other tab counts available', () => {
  const result = list('q=+ORDER+&role=Developer&status=Inactive')
  assert.deepEqual(result.rows, [projects[0]])
  assert.deepEqual(result.counts, { All: 2, Active: 1, Inactive: 1 })
  assert.deepEqual(list('status=Active&role=ReadOnly').rows, [projects[2]])
  assert.equal(roleLabel('ReadOnly'), 'Read only')
  assert.equal(roleLabel(null), '—')
})

test('searches the full ID case-insensitively and handles missing matches', () => {
  assert.deepEqual(list('q=CBDE').rows, [projects[1]])
  assert.deepEqual(list('q=B341012F-CBDE').rows, [projects[1]])
  assert.deepEqual(list('q=orders&status=Inactive').rows, [])
  assert.deepEqual(list('q=missing').counts, { All: 0, Active: 0, Inactive: 0 })
})

test('falls back to all projects for unknown filters and handles an empty account', () => {
  assert.deepEqual(list('role=invalid&status=invalid&sort=invalid'), list(''))
  assert.deepEqual(projectDirectory([], new URLSearchParams()).rows, [])
})
