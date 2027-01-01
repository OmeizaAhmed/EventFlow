import { Link, useLocation } from 'react-router-dom'
import { TriangleAlert } from 'lucide-react'
import type { Counts } from '../../api/recovery'
import { label, replayNotice, timeText, updateSearch } from '../../recovery'
import type { Query, ReplayAvailability } from '../../recovery'
import { Timestamp } from '../Activity'
import { Button } from '../Controls'
import { EmptyState, ErrorState } from '../Feedback'

export function AvailabilityNote({ availability }: { availability?: ReplayAvailability }) {
  if (availability?.acceptanceEnabled) return null
  return <p className="muted" role="status">{replayNotice(availability?.reason) ||
    'Bulk replay availability could not be verified. Refresh to check again.'}</p>
}

export function Time({ value, date = false }: { value: string | null; date?: boolean }) {
  if (!value) return <>—</>
  if (!date) return <Timestamp value={value}>{timeText(value)}</Timestamp>
  const start = new Date(value)
  const day = start.toDateString() === new Date().toDateString() ? 'Today'
    : start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return <div>{day}<br /><Timestamp value={value}>{start.toLocaleTimeString(undefined,
    { hour: 'numeric', minute: '2-digit' })}</Timestamp></div>
}

export function ErrorBadge({ row }: { row: { lastHttpStatusCode: number | null; failureKind: string | null } }) {
  return <span className="badge" data-status="Failed"><TriangleAlert />
    {row.lastHttpStatusCode ? 'HTTP ' + row.lastHttpStatusCode : row.failureKind ? label(row.failureKind) : 'No response'}
  </span>
}

const tones: Record<string, string> = {
  Completed: 'Delivered', PartialSuccess: 'RetryScheduled', Running: 'Processing', Blocked: 'RetryScheduled',
}
export function BatchBadge({ status }: { status: string }) {
  return <span className="badge" data-status={tones[status] ?? status}>{label(status)}</span>
}

export function Outcomes({ counts, progress = false }: { counts: Counts; progress?: boolean }) {
  const { total, completed, delivered, failed, remaining, skipped } = counts
  const stats = { delivered, failed, ...(remaining ? { remaining } : {}), ...(skipped ? { skipped } : {}) }
  return <div className="replay-outcomes">
    <div className="replay-bar" role="progressbar" aria-label="Replay progress" aria-valuenow={completed}
      aria-valuemax={total} aria-valuetext={completed + ' of ' + total + ' complete'}>
      {Object.entries(progress ? { completed, remaining } : stats).map(([key, count]) =>
        <i key={key} data-part={key} style={{ flexGrow: count }} />)}
    </div>
    <div className="replay-stats">{Object.entries(stats).map(([key, count]) =>
      <span key={key}><b>{count.toLocaleString()}</b> {key}</span>)}</div>
  </div>
}

export function Tabs({ view, query, counts }: {
  view: 'incidents' | 'items'; query: Query; counts: Record<string, number | undefined>
}) {
  const { state } = useLocation()
  const field = view === 'incidents' ? 'recovery' : 'outcome'
  return <nav className="delivery-statuses replay-tabs" aria-label={'Filter by ' + field}>
    {Object.entries(counts).map(([key, count]) =>
      <Link key={key} to={{ search: updateSearch(view, query, { [field]: key || undefined }).toString() }}
        state={{ ...state, returnKey: undefined }} aria-current={(query[field] || '') === key ? 'page' : undefined}>
        {view === 'items' && key && <i data-tone={key} />}{key ? label(key) : 'All'}
        <span className="muted">{count?.toLocaleString() ?? '—'}</span>
      </Link>)}
  </nav>
}

export function ResultsMessage({ error, retry, reset, title, filtered }: {
  error?: string; retry: () => void; reset: string; title: string; filtered: boolean
}) {
  const { state } = useLocation()
  const clear = <Link state={state} to={reset}>Clear filters</Link>
  return error ? <ErrorState title="Couldn’t load results">
    <p>{error}</p><Button onClick={retry}>Try again</Button>{clear}
  </ErrorState> : <EmptyState title={filtered ? 'No matches on this page' : title}>{filtered && clear}</EmptyState>
}
