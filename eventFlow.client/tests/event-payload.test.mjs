import assert from 'node:assert/strict'
import test from 'node:test'
import { preparePayload } from '../src/event-payload.ts'

test('formatting preserves the original numeric tokens, duplicate keys and escapes', () => {
  const payload = preparePayload(String.raw`{"9":9007199254740993,"1":-1.20e+12,"9":"a \"quote\", [\\] \u0010"}`)
  assert.equal(payload.formatted, String.raw`{
  "9": 9007199254740993,
  "1": -1.20e+12,
  "9": "a \"quote\", [\\] \u0010"
}`)
  assert.equal(payload.lines[1].kind, 'number')
  assert.equal(payload.lines[3].kind, 'string')
})

test('folding matches nested closing lines, preserving trailing commas and empty containers', () => {
  const original = { items: [{ active: true }, {}, [], null], more: false }
  const payload = preparePayload(JSON.stringify(original))
  assert.equal(payload.formatted, JSON.stringify(original, null, 2))
  assert.deepEqual(payload.lines.flatMap((line, index) => line.end ? [[index, line.end]] : []),
    [[0, 10], [1, 8], [2, 4]])
  assert.equal(payload.lines[4].comma, true)
  assert.equal(payload.lines[8].comma, true)
  assert.equal(payload.lines[7].kind, 'literal')
})

test('root values are valid and markup remains text', () => {
  for (const value of ['null', '1', 'false', '[]', '{}', '"<b>event</b>"']) {
    assert.equal(preparePayload('  ' + value + '\n').formatted, value)
  }
})

test('invalid JSON falls back to raw text', () => {
  for (const input of ['', '<b>invalid JSON</b>', '{"amount":}', '[1,]']) {
    assert.match(preparePayload(input).reason, /not valid JSON/)
  }
})

test('excessive length, line count or nesting switches to raw text', () => {
  const large = [
    '"' + 'x'.repeat(1_000_000) + '"',
    JSON.stringify(Array(5000).fill(1)),
    '['.repeat(130) + ']'.repeat(130),
  ]
  for (const input of large) assert.match(preparePayload(input).reason, /too large/)
})
