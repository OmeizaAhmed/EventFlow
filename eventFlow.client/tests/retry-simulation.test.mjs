import assert from 'node:assert/strict'
import test from 'node:test'
import { demoLimit, retryExamples, retrySnapshot } from '../src/components/landing/retry-simulation.ts'

test('retries stop independently as each sample webhook succeeds', () => {
  const signup = retryExamples.find(item => item.event === 'user.registered')
  const first = retrySnapshot(signup, 1)
  assert.equal(first.waiting, 2)
  assert.deepEqual(first.rows.map(row => row.status), ['Delivered', 'RetryScheduled', 'RetryScheduled'])

  const second = retrySnapshot(signup, 2)
  assert.equal(second.waiting, 1)
  assert.equal(second.deadLetters, 0)
  assert.equal(second.rows[1].status, 'Delivered')
  assert.deepEqual(retrySnapshot(signup, 3).rows.map(row => row.history), [[200], [503, 200], [503, 503, 503]])
})

test('each use case can be skipped to its final state and played again from an empty queue history', () => {
  for (const example of retryExamples) {
    const finished = retrySnapshot(example, demoLimit)
    assert.equal(finished.waiting, 0)
    assert.equal(finished.deadLetters, 1)
    for (const { history, status } of finished.rows) {
      if (status === 'DeadLetter') assert.deepEqual(history, [503, 503, 503])
      else {
        assert.equal(status, 'Delivered')
        assert.equal(history.indexOf(200), history.length - 1)
      }
    }
    const reset = retrySnapshot(example, 0)
    assert.ok(reset.rows.every(row => row.status === 'Queued' && !row.history.length))
    assert.equal(reset.waiting, 0)
    assert.equal(reset.deadLetters, 0)
  }
})
