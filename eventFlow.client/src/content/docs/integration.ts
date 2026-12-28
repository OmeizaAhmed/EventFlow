import type { Guide } from '../../documentation'
import { examplePayload } from './getting-started.ts'

const publish = `export async function publishOrder(eventKey, order) {
  const { EVENTFLOW_ORIGIN, PROJECT_ID, EVENTFLOW_API_KEY } = process.env
  const url = new URL('/api/projects/' + PROJECT_ID + '/events', EVENTFLOW_ORIGIN)
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': EVENTFLOW_API_KEY,
      'Idempotency-Key': eventKey
    },
    body: JSON.stringify({ eventType: 'order.created', payload: order })
  })
  if (response.status !== 202) {
    throw new Error('Publication failed with HTTP ' + response.status)
  }
  return response.json()
}`

const verify = `import { createHmac, timingSafeEqual } from 'node:crypto'

export function verifyWebhook(rawBody, signature, secret) {
  const match = /^t=(\\d+),v1=([0-9a-f]{64})$/.exec(signature ?? '')
  if (!match || !secret || !Buffer.isBuffer(rawBody)) return false
  const [, timestamp, hex] = match
  const age = Math.abs(Date.now() / 1000 - Number(timestamp))
  if (age > 300) return false

  const expected = createHmac('sha256', secret)
    .update(timestamp + '.', 'utf8')
    .update(rawBody)
    .digest()
  return timingSafeEqual(expected, Buffer.from(hex, 'hex'))
}`

export const integration: Guide = {
  slug: 'publishing-events', label: 'API integration', title: 'Publish events through the API',
  summary: 'Publish from your server, handle the receipt and verify the webhook when it reaches your receiver.',
  shortcut: 'Events',
  sections: [
    {
      id: 'request', title: 'Prepare the request',
      body: 'Copy the project ID from **Overview**. Use a live key issued for that project. Send `POST /api/projects/{projectId}/events` with `Content-Type: application/json`, `X-API-Key` and a unique `Idempotency-Key` for this event.\nThe request body has two fields. Choose an `eventType` that matches a subscription and supply your data as `payload`.',
      example: { language: 'JSON', code: JSON.stringify({ eventType: 'order.created', payload: examplePayload }, null, 2) },
      note: { kind: 'warning', text: 'Send from a trusted server. Keep the live key out of browser code, URLs and logs. A dashboard sign-in alone cannot publish an event.' },
    },
    {
      id: 'publish', title: 'Send from Node.js',
      body: 'Set `EVENTFLOW_ORIGIN` to the HTTPS origin serving your EventFlow API, `PROJECT_ID` to the full ID and `EVENTFLOW_API_KEY` to the live key. The example uses Node.js with built-in `fetch`.\nCall `publishOrder` with a stable event key and the order object from the example payload. The function adds the outer event type and payload fields.',
      example: { language: 'JavaScript', code: publish },
    },
    {
      id: 'receipt', title: 'Read the receipt',
      body: 'A `202 Accepted` response contains `eventId`, `createdAt` and `deliveryCount`. Save the event ID to trace the publication in **Deliveries**. The count describes the deliveries created for the event. It can be zero if no active destination matched. Each delivery completes separately.',
    },
    {
      id: 'idempotency', title: 'Retry with an idempotency key',
      body: 'Generate a unique ID when your application records a new event. Store it alongside that event. Send one nonblank `Idempotency-Key` value of up to 200 characters.\nIf the connection fails before you get a response, resend the same type and JSON data with the same key. EventFlow returns the existing receipt for a matching publication in that project. A different event under the same key returns `409 idempotency_conflict`. Give each new event its own key.',
    },
    {
      id: 'receive', title: 'Receive a webhook',
      body: 'The receiver gets an HTTPS `POST` with the payload itself as the JSON body. Capture the raw request bytes before parsing JSON. Read `EventFlow-Event-Type`, `EventFlow-Event-Id` and `EventFlow-Delivery-Id` to associate the request with the dashboard record.\nVerify the signature, then durably record or enqueue the work before returning a `2xx` response. Guard against duplicate side effects using the event ID in the context of the receiving service. A replay carries the same event ID and a new delivery ID.',
    },
    {
      id: 'verify-signatures', title: 'Verify webhook signatures',
      body: 'Pass the original body as a Node.js Buffer, the `EventFlow-Signature` header and this endpoint’s signing secret to the verifier. The header has the form `t=timestamp,v1=hex`. The timestamp is Unix time in seconds.\nEventFlow signs the timestamp, a period and the original body with HMAC-SHA256. The example checks a five-minute clock window as a receiver policy and compares the signature bytes in constant time. Reject a failed check before processing the event.',
      example: { language: 'JavaScript', code: verify },
      note: { kind: 'tip', text: 'Use the exact incoming bytes. Reformatting or parsing and re-serializing the JSON can change the signature input.' },
      related: 'deliveries',
    },
  ],
}
