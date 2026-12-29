import type { Project } from './api/client'
import type { Delivery, Endpoint } from './api/overview'

export function canManageEvents(role: Project['role']) {
  return role === 'Owner' || role === 'Admin' || role === 'Developer'
}

export function isUnreadDeadLetter(delivery: Pick<Delivery, 'status' | 'deadLetterReadAt'>) {
  return delivery.status === 'DeadLetter' && delivery.deadLetterReadAt === null
}

export function shouldMarkRead(role: Project['role'], delivery: Pick<Delivery, 'status' | 'deadLetterReadAt'>) {
  return canManageEvents(role) && isUnreadDeadLetter(delivery)
}

export function replayAccess(project: Pick<Project, 'role' | 'isActive'>, status: Delivery['status'],
  endpoint: Pick<Endpoint, 'isActive'> | null) {
  if (!canManageEvents(project.role) ||
      !['Failed', 'DeadLetter', 'Delivered'].includes(status)) return { visible: false }
  if (!project.isActive) return { visible: true, reason: 'Activate the project before replaying this delivery.' }
  if (!endpoint) return { visible: true, reason: 'Replay is unavailable until the endpoint status can be verified.' }
  if (!endpoint.isActive) return { visible: true, reason: 'Activate the endpoint before replaying this delivery.' }
  return { visible: true }
}

export const timestamp = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
  second: '2-digit', hourCycle: 'h23', timeZone: 'UTC', timeZoneName: 'short',
})

export function retryCountdown(remainingMs: number) {
  if (remainingMs <= 0) return 'Due now'
  const seconds = Math.ceil(remainingMs / 1000)
  if (seconds < 60) return 'in ' + seconds + ' sec'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  const prefix = hours ? hours + 'h ' : ''
  return 'in ' + prefix + minutes + 'm ' + String(seconds % 60).padStart(2, '0') + 's'
}

export function attemptTime(value: string, createdAt: string) {
  const iso = new Date(value).toISOString()
  return iso.startsWith(new Date(createdAt).toISOString().slice(0, 10))
    ? iso.slice(11, 19) : iso.slice(0, 10) + ' ' + iso.slice(11, 19)
}
