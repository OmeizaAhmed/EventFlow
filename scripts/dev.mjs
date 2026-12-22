import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { connect } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const client = fileURLToPath(new URL('../eventFlow.client/', import.meta.url))
const services = new Set()
const options = { stdio: 'inherit', windowsHide: true }
const shell = process.env.ComSpec || 'cmd.exe'

function listening(port) {
  return new Promise(resolve => {
    const socket = connect(port, 'localhost')
    socket.once('error', () => resolve(false))
    socket.once('connect', () => {
      socket.end()
      resolve(true)
    })
  })
}

function stop(code) {
  process.exitCode = code
  // Both npm and dotnet run start child processes. Only stop trees we started.
  for (const child of services) {
    if (child.pid && child.exitCode === null) {
      spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
        windowsHide: true, stdio: 'ignore',
      })
    }
  }
  services.clear()
}

function start(name, command, args, cwd) {
  const child = spawn(command, args, { ...options, cwd })
  services.add(child)
  child.once('error', error => {
    console.error(`Could not start ${name}: ${error.message}`)
    stop(1)
  })
  child.once('exit', code => {
    if (!services.delete(child)) return
    console.log(`${name} stopped. Stopping EventFlow.`)
    stop(code ?? 1)
  })
}

for (const port of [7056, 5001, 5173]) {
  if (await listening(port)) {
    console.error(`Port ${port} is already in use. Close the existing server before starting EventFlow.`)
    process.exit(1)
  }
}

if (!existsSync(new URL('../eventFlow.client/node_modules/', import.meta.url))) {
  console.log('Installing frontend dependencies from package-lock.json...')
  const install = spawnSync(shell, ['/d', '/c', 'npm.cmd ci'], { ...options, cwd: client })
  if (install.status !== 0) process.exit(1)
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
console.log('Starting EventFlow. Press Ctrl+C to stop both services.')
// Keep concurrent build output readable in a single terminal.
process.env.MSBUILDTERMINALLOGGER = 'off'
start('API', 'dotnet.exe', ['run', '--project', 'src/EventFlow.Presentation.Api', '--launch-profile', 'https'], root)
start('Frontend', shell, ['/d', '/c', 'npm.cmd run dev -- --clearScreen false'], client)

while (services.size) {
  if (await listening(7056) && await listening(5173)) {
    console.log('\nEventFlow is ready. Open http://localhost:5173')
    console.log('API: https://localhost:7056\n')
    break
  }
  await wait(500)
}
