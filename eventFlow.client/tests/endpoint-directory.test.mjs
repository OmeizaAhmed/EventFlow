import assert from 'node:assert/strict'
import test from 'node:test'
import { endpointDirectory, endpointUrlError } from '../src/endpoint-directory.ts'

const endpoints = [
  { description: 'Inventory', url: 'https://stock.example.com/hooks', endpointId: 'a17b4c82-1234',
    isActive: true, createdAt: '2026-11-12T14:00:00Z' },
  { description: 'Warehouse', url: 'https://stock.example.com/events', endpointId: '31bc8942-f321',
    isActive: false, createdAt: '2026-12-11T14:00:00Z' },
]
const list = (query = '', params = '') => endpointDirectory(endpoints, query, new URLSearchParams(params))

test('sorts by creation date without changing the original endpoint list', () => {
  assert.deepEqual(list().rows, [endpoints[1], endpoints[0]])
  assert.deepEqual(list('', 'sort=oldest').rows, endpoints)
  assert.equal(endpoints[0].description, 'Inventory')
})

test('matches names, full URLs and IDs, ignoring case and surrounding whitespace', () => {
  for (const term of [' INVENTORY ', 'https://stock.example.com/HOOKS', 'A17B4C82-1234', 'b4c82']) {
    assert.deepEqual(list(term).rows, [endpoints[0]])
  }
  assert.deepEqual(list('missing').rows, [])
})

test('status counts use the current search and remain independent of the selected tab', () => {
  const matching = list('stock', 'status=Inactive')
  assert.deepEqual(matching.counts, { All: 2, Active: 1, Inactive: 1 })
  assert.deepEqual(matching.rows, [endpoints[1]])
  const empty = list('hooks', 'status=Inactive')
  assert.deepEqual(empty.rows, [])
  assert.deepEqual(empty.counts, { All: 1, Active: 1, Inactive: 0 })
  assert.equal(list('', 'status=Unknown').status, 'All')
})

test('requires absolute HTTPS URLs without embedded credentials', () => {
  assert.equal(endpointUrlError('https://hooks.example.org:8080/v2/orders?topic=a@b'), undefined)
  for (const value of ['', 'http://example.org', 'https:///hooks', 'https://example.org:0', 'https://bad name']) {
    assert.match(endpointUrlError(value), /HTTPS/)
  }
  assert.match(endpointUrlError('https://user@example.org/events'), /credentials/)
})
