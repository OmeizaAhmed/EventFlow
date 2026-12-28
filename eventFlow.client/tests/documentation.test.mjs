import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createHmac, randomUUID } from 'node:crypto'
import { findGuide, guides, guideIndex } from '../src/content/docs/index.ts'
import { docsPath, projectContext, guideShortcut, searchGuides } from '../src/documentation.ts'

test('the documentation entry points and every article link resolve to unique pages and sections', () => {
  assert.equal(findGuide(''), findGuide('quickstart'))
  assert.equal(findGuide('publishing-events').label, 'API integration')
  assert.equal(findGuide('does-not-exist'), undefined)
  assert.equal(new Set(guides.map(guide => guide.slug)).size, guides.length)
  for (const guide of guides) {
    assert.match(guide.slug, /^[a-z0-9-]+$/)
    const ids = new Set()
    for (const section of guide.sections) {
      assert.match(section.id, /^[a-z0-9-]+$/)
      assert.ok(!ids.has(section.id))
      ids.add(section.id)
      if (section.related) assert.ok(findGuide(section.related), section.related)
      if (section.illustration) {
        for (const theme of ['dark', 'light']) {
          const file = section.illustration.file + '-' + theme + '.png'
          assert.ok(existsSync(new URL('../public/images/documentation/' + file, import.meta.url)), file)
        }
      }
    }
  }
})

test('search covers topic labels, headings, body text and example code with stable section links', () => {
  const search = value => searchGuides(guideIndex, value)
  assert.equal(search(' ').length, guides.length)
  assert.equal(search(' API KEYs ')[0].guide.slug, 'api-keys')
  assert.equal(search('rotate')[0].section.id, 'rotate')
  assert.equal(search('returned a successful')[0].section.id, 'statuses')
  assert.equal(search('timingSafeEqual')[0].section.id, 'verify-signatures')
  assert.ok(search('503 endpoint').some(hit => hit.guide.slug === 'troubleshooting'))
  assert.deepEqual(search('no-such-guide-here'), [])
})

test('project context is optional, restricted to a single ID and omitted from public share links', () => {
  const id = randomUUID()
  assert.equal(projectContext(id.toUpperCase()), id)
  assert.equal(projectContext(null), undefined)
  assert.equal(docsPath('', id), '/docs?project=' + id)
  assert.equal(docsPath('events', id, 'publish'), '/docs/events?project=' + id + '#publish')
  assert.equal(docsPath('events', undefined, 'publish'), '/docs/events#publish')
  for (const invalid of ['', '../projects', 'https://example.org', id + '&extra=1']) {
    assert.equal(docsPath('events', invalid), '/docs/events')
  }
})

test('dashboard shortcuts respect key management permissions and the dead letter filter', () => {
  for (const role of ['Owner', 'Admin']) {
    assert.equal(guideShortcut(findGuide('api-keys'), role).path, '/api-keys')
  }
  for (const role of ['Developer', 'ReadOnly', null]) {
    assert.equal(guideShortcut(findGuide('api-keys'), role), undefined)
  }
  assert.equal(guideShortcut(findGuide('events'), null), undefined)
  assert.equal(guideShortcut(findGuide('events'), 'unknown'), undefined)
  assert.equal(guideShortcut(findGuide('dead-letters'), 'ReadOnly').path, '/deliveries?status=DeadLetter')
})

function example(id) {
  return findGuide('publishing-events').sections.find(section => section.id === id).example.code
}

test('API request body wraps the exact Quickstart payload', () => {
  const payload = JSON.parse(findGuide('quickstart').sections.find(section => section.example).example.code)
  assert.deepEqual(JSON.parse(example('request')), { eventType: 'order.created', payload })
})

test('the publication example sends the documented request and returns the receipt', async context => {
  const { publishOrder } = await import('data:text/javascript,' + encodeURIComponent(example('publish')))
  const origin = 'https://eventflow.example'
  const projectId = randomUUID()
  const apiKey = randomUUID()
  const eventKey = randomUUID()
  const receipt = { eventId: randomUUID(), deliveryCount: 1, createdAt: new Date().toISOString() }
  const request = JSON.parse(example('request'))
  const previous = process.env
  process.env = { ...previous, EVENTFLOW_ORIGIN: origin, PROJECT_ID: projectId, EVENTFLOW_API_KEY: apiKey }
  context.after(() => { process.env = previous })
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, origin + '/api/projects/' + projectId + '/events')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers['X-API-Key'], apiKey)
    assert.equal(options.headers['Idempotency-Key'], eventKey)
    assert.deepEqual(JSON.parse(options.body), request)
    return Response.json(receipt, { status: 202 })
  })
  assert.deepEqual(await publishOrder(eventKey, request.payload), receipt)
})

test('the Node.js receiver example accepts the signed original bytes and rejects stale or altered input', async () => {
  const { verifyWebhook } = await import('data:text/javascript,' + encodeURIComponent(example('verify-signatures')))
  const secret = randomUUID()
  const raw = Buffer.from('{"item": "café"}')
  const now = Math.floor(Date.now() / 1000)
  function signature(timestamp) {
    const digest = createHmac('sha256', secret).update(timestamp + '.' + raw.toString()).digest('hex')
    return 't=' + timestamp + ',v1=' + digest
  }
  assert.equal(verifyWebhook(raw, signature(now), secret), true)
  assert.equal(verifyWebhook(Buffer.from('{"item":"café"}'), signature(now), secret), false)
  assert.equal(verifyWebhook(raw, signature(now - 600), secret), false)
  assert.equal(verifyWebhook(raw, undefined, secret), false)
})
