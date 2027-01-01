import { validId } from './delivery-history.ts'
import { readPaging } from './event-history.ts'

export const ranges = {
  '15m': 'Last 15 minutes', '30m': 'Last 30 minutes', '1h': 'Last hour', '3h': 'Last 3 hours',
  '6h': 'Last 6 hours', '12h': 'Last 12 hours', '24h': 'Last 24 hours', '7d': 'Last 7 days',
}
export const speeds = { Slow: 1, Standard: 5, Fast: 20 }
export type ReplayAvailability = { previewEnabled: boolean; acceptanceEnabled: boolean; reason: string | null }

export function replayNotice(reason?: string | null) {
  switch (reason) {
    case 'replay_workers_disabled': return 'Replay workers are disabled. New batches cannot start.'
    case 'replay_dispatch_paused': return 'Replay dispatch is paused. Outstanding deliveries will wait.'
    case 'replay_preview_disabled': return 'New previews and bulk replays are disabled.'
    case 'bulk_replay_disabled': return 'Bulk replay is available for preview only in this project.'
    default: return ''
  }
}
export type Speed = keyof typeof speeds
export const recoveryStates = ['Unresolved', 'Replaying', 'Recovered', 'ReplayFailed'] as const
export const batchStates = ['Queued', 'Running', 'Blocked', 'Completed', 'PartialSuccess', 'Failed', 'Skipped'] as const
export const outcomes = ['Delivered', 'Failed', 'Remaining', 'Skipped', 'Waiting', 'Active'] as const
export type Scope = {
  endpointId?: string; eventId?: string; eventType?: string; recovery?: string
  range?: string; from?: string; before?: string; timeField?: string
}
export type Query = Scope & {
  page: number; pageSize: number; direction?: string; outcome?: string; status?: string
  startedFrom?: string; startedBefore?: string
}
export type View = 'incidents' | 'history' | 'items'
export const label = (s: string) => s.replace(/([a-z])([A-Z])/g, (_, a, b) => a + ' ' + b.toLowerCase())
export const terminal = (s: string) => ['Completed', 'PartialSuccess', 'Failed', 'Skipped'].includes(s)
export const totalText = (n: number, noun = 'delivery') => n.toLocaleString() + ' ' +
  (n === 1 ? noun : noun.replace(/y$/, 'ie') + 's')

export function queryParams(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  return params
}

const fields = {
  incidents: ['eventId', 'eventType', 'endpointId', 'recovery', 'timeField', 'from', 'before', 'range'],
  history: ['endpointId', 'status', 'startedFrom', 'startedBefore'],
  items: ['outcome'],
}

export function readRecovery(view: View, search: URLSearchParams) {
  const query: Query = readPaging(search)
  if (!search.has('pageSize')) query.pageSize = 5
  const values = ['direction', ...fields[view]]
  for (const key of values) {
    const value = search.get(key)
    if (value) Object.assign(query, { [key]: value })
  }
  const allowed = [...values, 'page', 'pageSize', ...(view === 'incidents' ? ['status'] : [])]
  const invalid = [...search.keys()].some(k => !allowed.includes(k) || search.getAll(k).length > 1 || !search.get(k)?.trim()) ||
    [query.from, query.before, query.startedFrom, query.startedBefore].some(v => v && !Number.isFinite(Date.parse(v))) ||
    !validId(query.eventId ?? '') || !validId(query.endpointId ?? '') ||
    (query.eventType?.length ?? 0) > 100 || (query.range && (query.from || query.before || !Object.hasOwn(ranges, query.range))) ||
    (!!query.from !== !!query.before) || (query.direction && !['asc', 'desc'].includes(query.direction)) ||
    (query.timeField && !['createdAt', 'deadLetteredAt'].includes(query.timeField)) ||
    (query.recovery && !recoveryStates.some(s => s === query.recovery)) ||
    (query.status && !batchStates.some(s => s === query.status)) ||
    (query.outcome && !outcomes.some(s => s === query.outcome))
  return { query, invalid: !!invalid }
}

export function updateSearch(view: View, query: Query, changes: Partial<Query>) {
  const next = { ...query, page: 1, ...changes }
  return queryParams({ ...next, status: view === 'incidents' ? 'DeadLetter' : next.status,
    page: next.page === 1 ? undefined : next.page, pageSize: next.pageSize === 5 ? undefined : next.pageSize })
}

// Keep server precision when paging or previewing an already resolved relative window.
export function freezeWindow(query: Query, page?: { from: string | null; before: string | null } | null): Query {
  if (!query.range || !page?.from || !page.before) return query
  return { ...query, range: undefined, from: page.from, before: page.before }
}

export function previewBody(scope: Scope, speed: Speed, parentBatchId?: string) {
  if (parentBatchId) return { parentBatchId, speed }
  const { eventId, eventType, endpointId, timeField, recovery, range, from, before } = scope
  return { endpointId, eventId: eventId || undefined, eventType: eventType || undefined,
    recovery: recovery || undefined, timeField: timeField || 'deadLetteredAt', speed,
    ...(range ? { range } : { from, before }) }
}

export function localInput(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export function windowText(from: string, before: string) {
  if (![from, before].every(v => Number.isFinite(Date.parse(v)))) return 'Invalid dates'
  const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'long' })
  return format.formatRange(new Date(from), new Date(before))
}
export const zone = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' })
  .formatToParts(new Date()).find(part => part.type === 'timeZoneName')?.value
export function timeText(value: string) {
  const date = new Date(value)
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return date.toDateString() === new Date().toDateString() ? time :
    date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' · ' + time
}
