import type { ApiKey } from './api/keys'

export const keyTypes = ['All', 'Live', 'Test'] as const
export const keyStatuses = ['Active', 'Grace period', 'Revoked'] as const

export function keyStatus(key: ApiKey, now: number) {
  if (key.isRevoked) return 'Revoked'
  if (!key.revokedAt) return 'Active'
  return Date.parse(key.revokedAt) > now ? 'Grace period' : 'Revoked'
}

export function graceRemaining(deadline: string, now: number) {
  const ms = Date.parse(deadline) - now
  if (ms <= 0) return 'Revoked'
  if (ms <= 60_000) {
    const seconds = Math.ceil(ms / 1000)
    return seconds === 1 ? '1 second' : seconds + ' seconds'
  }
  return Math.ceil(ms / 60_000) + ' minutes'
}

// Update only when the displayed countdown or status can change.
export function nextKeyUpdate(keys: ApiKey[], now: number) {
  let delay = Infinity
  for (const key of keys) {
    if (key.isRevoked || !key.revokedAt) continue
    const remaining = Date.parse(key.revokedAt) - now
    if (remaining <= 0) continue
    const unit = remaining <= 60_000 ? 1000 : 60_000
    delay = Math.min(delay, remaining % unit || unit)
  }
  return delay
}

export function keyDirectory(keys: ApiKey[], query: string, params: URLSearchParams, now: number) {
  const term = query.trim().toLowerCase()
  const type = keyTypes.find(t => t === params.get('type')) ?? 'All'
  const status = keyStatuses.find(s => s === params.get('status')) ?? ''
  const ascending = params.get('sort') === 'oldest'
  const matches = keys.filter(key => (!status || keyStatus(key, now) === status) &&
    (key.keyPrefix.toLowerCase().includes(term) || key.apiKeyId.toLowerCase().includes(term)))
  const live = matches.filter(key => key.isLive).length
  const counts = { All: matches.length, Live: live, Test: matches.length - live }
  const rows = matches.filter(key => type === 'All' || key.isLive === (type === 'Live'))
  rows.sort((a, b) => (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * (ascending ? 1 : -1))
  return { type, status, counts, ascending, rows }
}

export const keyDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
})
export const keyTime = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short',
})
