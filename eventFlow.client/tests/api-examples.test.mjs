import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { Server } from 'node:http'
import { Readable } from 'node:stream'
import { curlExample, serverExamples } from '../src/content/api-examples.ts'

const node = serverExamples['Node.js']
const run = example => import('data:text/javascript,' + encodeURIComponent(example.code))

test('the Node.js and cURL publishers send the same event with a project key and a stable idempotency key', async t => {
  const previous = process.env
  const origin = 'https://eventflow.example'
  const project = randomUUID()
  const key = randomUUID()
  process.env = { ...previous, BASE_URL: origin, PROJECT_ID: project, EVENTFLOW_KEY: key }
  t.after(() => { process.env = previous })
  const curl = curlExample.code.replaceAll('\\\n', '').replace('$BASE_URL', origin)
    .replace('$PROJECT_ID', project).replace('$EVENTFLOW_KEY', key)
  const send = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 202 }))
  await run(node.publish)
  assert.equal(send.mock.callCount(), 1)
  const [url, request] = send.mock.calls[0].arguments
  assert.equal(url.href, origin + '/api/projects/' + project + '/events')
  assert.ok(curl.includes('"' + url.href + '"'))
  assert.equal(request.method, 'POST')
  assert.equal(request.headers.Authorization, 'Bearer ' + key)
  assert.equal(request.headers['Idempotency-Key'], 'order-123-created')
  for (const [header, value] of Object.entries(request.headers)) {
    assert.ok(curl.includes('-H "' + header + ': ' + value + '"'))
  }
  const body = JSON.parse(curl.match(/--data '([^']+)'/)[1])
  assert.deepEqual(body, { eventType: 'order.created', payload: { orderId: '123' } })
  assert.deepEqual(JSON.parse(request.body), body)
})

test('the Node.js receiver checks the signed bytes and timestamp before processing a webhook', async t => {
  const previous = process.env
  const secret = randomUUID()
  process.env = { ...previous, EVENTFLOW_SIGNING_SECRET: secret }
  t.after(() => { process.env = previous })
  // Capture the example handler without opening a port.
  let receive
  t.mock.method(Server.prototype, 'listen', function () {
    receive = this.listeners('request')[0]
    return this
  })
  await run(node.receive)
  const now = Math.floor(Date.now() / 1000)
  const raw = '{"orderId": "123"}'
  async function send(timestamp, body) {
    const signature = createHmac('sha256', secret).update(timestamp + '.' + raw).digest('hex')
    const req = Object.assign(Readable.from([Buffer.from(body)]), {
      method: 'POST', url: '/webhooks/eventflow',
      headers: { 'eventflow-signature': 't=' + timestamp + ',v1=' + signature },
    })
    return receive(req, { writeHead: status => ({ end: () => status }) })
  }
  assert.equal(await send(now, raw), 204)
  assert.equal(await send(now, '{"orderId":"123"}'), 401)
  assert.equal(await send(now - 600, raw), 401)
})
