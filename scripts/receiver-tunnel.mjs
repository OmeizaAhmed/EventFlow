import { createRequire } from 'node:module'
import { join } from 'node:path'

const requireSdk = createRequire(join(process.env.LOCALAPPDATA, 'EventFlow', 'ngrok', 'package.json'))
const receiverPid = Number(process.argv[2])
const routes = [
  '/success', '/fail/1', '/fail/2', '/fail/3', '/dead-letter',
  '/exhaust', '/timeout', '/status/429', '/delay/3000',
]

let token = process.env.NGROK_AUTHTOKEN?.trim()
delete process.env.NGROK_AUTHTOKEN
let tunnel
let stopping = false

async function stop(code) {
  if (stopping) return
  stopping = true
  setTimeout(() => process.exit(code), 3000).unref()
  try {
    await tunnel?.close()
  } finally {
    process.exit(code)
  }
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

try {
  const ngrok = requireSdk('@ngrok/ngrok')
  // Signal zero checks process existence without terminating it.
  process.kill(receiverPid, 0)
  setInterval(() => {
    try {
      process.kill(receiverPid, 0)
    } catch {
      console.error('The receiver exited. Closing the public tunnel.')
      void stop(1)
    }
  }, 1000)
  console.log('Connecting to ngrok...')
  tunnel = await ngrok.forward({ addr: '127.0.0.1:5088', authtoken: token })
  token = undefined
  const url = new URL(tunnel.url())
  if (url.protocol !== 'https:') throw new Error('Expected HTTPS')
  console.log('\nPublic health check: ' + url.origin + '/health\n')
  for (const route of routes) console.log(url.origin + route)
  console.log('\nUse test data only. Keep this window open. Press Ctrl+C to stop.')
} catch (error) {
  // SDK errors can include credentials. Only display the public ngrok error code.
  const code = String(error).match(/ERR_NGROK_\d+/)?.[0]
  console.error(code ? 'ngrok error: ' + code : 'Could not open the tunnel. Check the SDK, network and token.')
  await stop(1)
}
