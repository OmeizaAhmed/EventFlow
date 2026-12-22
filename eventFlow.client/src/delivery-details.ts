import type { Project } from './api/client'
import type { Delivery, Endpoint } from './api/overview'

export function replayAccess(project: Pick<Project, 'role' | 'isActive'>, status: Delivery['status'],
  endpoint: Pick<Endpoint, 'isActive'> | null) {
  if (!['Owner', 'Admin', 'Developer'].includes(project.role ?? '') ||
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

export function attemptTime(value: string, createdAt: string) {
  const iso = new Date(value).toISOString()
  return iso.startsWith(new Date(createdAt).toISOString().slice(0, 10))
    ? iso.slice(11, 19) : iso.slice(0, 10) + ' ' + iso.slice(11, 19)
}
