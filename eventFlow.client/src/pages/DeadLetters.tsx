import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronDown, History, RefreshCw, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react'
import { deliveryPath, projectBase } from '../api/overview'
import { deadPath, getRelated, historyPath } from '../api/recovery'
import type { Incident, Target } from '../api/recovery'
import type { loadIncidents } from '../replay-loaders'
import { validId } from '../delivery-history'
import { canManageEvents } from '../delivery-details'
import { freezeWindow, label, windowText } from '../recovery'
import type { Query } from '../recovery'
import { CopyId } from '../components/Activity'
import { Button } from '../components/Controls'
import { DataTable } from '../components/DataTable'
import { StatusBadge } from '../components/Feedback'
import { HistoryFooter } from '../components/HistoryFooter'
import { MarkAllDeadLettersRead } from '../components/MarkAllDeadLettersRead'
import { Modal } from '../components/Overlay'
import { BulkReplay } from '../components/recovery/BulkReplay'
import { Choose, EndpointPicker, EventType, TimePicker } from '../components/recovery/Filters'
import { useRead, useRecoveryPage } from '../components/recovery/hooks'
import { AvailabilityNote, ErrorBadge, ResultsMessage, Tabs, Time } from '../components/recovery/Shared'

export default function DeadLetters({ result }: { result: Awaited<ReturnType<typeof loadIncidents>> }) {
  const { query, data, error } = result
  const fixed = freezeWindow(query, data)
  const { id, project, busy, reload, update, location } = useRecoveryPage('incidents', fixed)
  const manage = canManageEvents(project.role)
  const [replay, setReplay] = useState(false)
  const [related, setRelated] = useState<Incident>()
  const [more, setMore] = useState(false)
  const [selected, setSelected] = useState<Target>()
  const [draft, setDraft] = useState<string>()
  const eventId = draft ?? query.eventId ?? ''
  const dirty = eventId.trim() !== (query.eventId ?? '')
  const invalid = !validId(eventId.trim())
  const name = data?.items.find(row => row.endpointId === query.endpointId)?.endpoint.label ??
    (selected?.id === query.endpointId ? selected?.name : undefined)
  const counts = data?.counts
  const created = query.timeField === 'createdAt'
  const filtered = !!(query.eventId || query.endpointId || query.eventType || query.recovery || query.range || query.from || query.page > 1)
  const origin = { deliveriesSearch: location.search }
  const ascending = query.direction === 'asc'
  return <div className="events-page deliveries-page recovery-page" aria-busy={busy}>
    <header className="overview-heading">
      <div className="project-caption"><h1>Dead letters</h1><span className="event-count">{counts?.all.toLocaleString() ?? '—'}</span></div>
      <div className="overview-actions">
        {manage && <MarkAllDeadLettersRead project={project} busy={busy} reload={reload} />}
        <Link className="button secondary" to={historyPath(id)} state={{ incidentSearch: location.search }}><History />Replay history</Link>
        {manage && <Button variant="primary" disabled={!data?.availability?.previewEnabled || busy || !project.isActive || dirty}
          aria-haspopup="dialog" onClick={() => setReplay(true)}><RotateCcw />Bulk replay</Button>}
      </div>
    </header>
    {manage && !project.isActive && <p className="muted">Activate the project to replay deliveries.</p>}
    {manage && project.isActive && data && <AvailabilityNote availability={data.availability} />}
    <section className="activity-panel" aria-label="Dead letters">
      <Tabs view="incidents" query={fixed} counts={{ '': counts?.all, Unresolved: counts?.unresolved,
        Replaying: counts?.replaying, Recovered: counts?.recovered, ReplayFailed: counts?.replayFailed }} />
      <div className="replay-toolbar">
        <form className="event-filter" role="search" onSubmit={e => {
          e.preventDefault()
          if (!invalid) { update({ eventId: eventId.trim() }); setDraft(undefined) }
        }}>
          <Search /><input aria-label="Filter by event ID" placeholder="Filter by event ID" value={eventId}
            onChange={e => setDraft(e.target.value)} aria-invalid={invalid} spellCheck={false} />
          {eventId && <button type="button" className="icon-button" aria-label="Clear event ID"
            onClick={() => { setDraft(undefined); if (query.eventId) update({ eventId: '' }) }}><X /></button>}
          {dirty && <Button type="submit" disabled={invalid}>Apply</Button>}
        </form>
        <EndpointPicker id={id} selected={query.endpointId} name={name}
          select={t => { setSelected(t); update({ endpointId: t?.id }) }} />
        <TimePicker scope={query} change={update} />
        <Button aria-label="More filters" title="More filters" onClick={() => setMore(true)}><SlidersHorizontal /></Button>
        <Button className="push-end" aria-label="Refresh" title="Refresh" disabled={busy} onClick={reload}>
          <RefreshCw className={busy ? 'spin' : ''} /></Button>
      </div>
      {invalid && <p role="alert" className="error-text replay-note">Enter the complete event ID.</p>}
      {(created || query.eventType || query.from || filtered) && <div className="replay-note">
        {created && <span>Filtered by creation time</span>}
        {query.eventType && <code>{query.eventType}</code>}
        {query.from && query.before && <span>{windowText(query.from, query.before)}</span>}
        <Link to={deadPath(id)} onClick={() => setDraft(undefined)}>Clear filters</Link>
      </div>}
      {!!(counts?.needsReview || data?.unknownTimeCount || data?.estimatedCount) && <p className="replay-note" role="status">
        {counts?.needsReview || 0} need review · {data?.estimatedCount} estimated times · {data?.unknownTimeCount} unknown times
      </p>}
      <DataTable label="Dead-letter incidents" busy={busy} rows={data?.items ?? []} rowKey={row => row.incidentId}
        empty={<ResultsMessage title="No dead letters yet" filtered={filtered} reset={deadPath(id)} error={error} retry={reload} />}
        columns={[
          { key: 'event', heading: 'Event / Delivery ID', cell: row => <div className="replay-event">
            {!!row.unreadCount && <i className="unread-mark"><span className="sr-only">{row.unreadCount} unread</span></i>}
            <strong><code>{row.eventType}</code></strong><CopyId value={row.incidentId} /></div> },
          { key: 'endpoint', heading: 'Endpoint', cell: row => <span>{row.endpoint.label}{!row.endpoint.isActive && ' · Inactive'}</span> },
          { key: 'error', heading: 'Last error', cell: row => <ErrorBadge row={row} /> },
          { key: 'attempts', heading: 'Attempts', cell: row => row.attemptCount },
          { key: 'time', heading: created ? 'Created' : 'Dead-lettered', sort: { ascending,
            toggle: () => update({ direction: ascending ? 'desc' : 'asc' }) },
            cell: row => <span>{!created && row.deadLetterTimeEstimated && '≈ '}<Time value={created ? row.createdAt : row.deadLetteredAt} /></span> },
          { key: 'state', heading: 'Recovery', cell: row => <button className="recovery-state" aria-haspopup="dialog"
            title="View related deliveries" onClick={() => setRelated(row)}><i data-tone={row.recovery} />
            {row.recovery ? label(row.recovery) : 'Needs review'}<ChevronDown /></button> },
          { key: 'inspect', heading: 'Action', hideHeading: true, cell: row =>
            <Link className="replay-link" to={deliveryPath(id, row.incidentId)} state={origin}>Inspect<ArrowUpRight /></Link> },
        ]} />
      {!!data?.items.length && <HistoryFooter label="Dead letter pages" query={query} update={update} total={data.totalCount} />}
    </section>
    <Link className="replay-link" to={projectBase(id) + '/deliveries'}>All deliveries<ArrowUpRight /></Link>
    {replay && data && <BulkReplay id={id} scope={fixed} preset={query.range} name={name} matches={data.totalCount}
      close={changed => { setReplay(false); if (changed) reload() }} />}
    {more && <MoreFilters query={query} apply={update} close={() => setMore(false)} />}
    {related && <Related id={id} row={related} search={location.search} close={() => setRelated(undefined)} />}
  </div>
}

function MoreFilters({ query, apply, close }: { query: Query; apply: (q: Partial<Query>) => void; close: () => void }) {
  const [type, setType] = useState(query.eventType || '')
  const [field, setField] = useState(query.timeField || 'deadLetteredAt')
  const [direction, setDirection] = useState(query.direction || 'desc')
  return <Modal title="More filters" onClose={close}>
    <EventType value={type} change={setType} />
    <div className="field">Filter and sort by<Choose label="Filter and sort by" value={field}
      choices={{ deadLetteredAt: 'Dead-letter time', createdAt: 'Creation time' }} change={setField} /></div>
    <div className="field">Order<Choose label="Order" value={direction}
      choices={{ desc: 'Newest first', asc: 'Oldest first' }} change={setDirection} /></div>
    <div className="actions"><Button onClick={close}>Cancel</Button>
      <Button variant="primary" disabled={!!type && !type.trim()} onClick={() => {
        apply({ eventType: type, timeField: field, direction }); close()
      }}>Apply filters</Button></div>
  </Modal>
}

function Related({ id, row, search, close }: { id: string; row: Incident; search: string; close: () => void }) {
  const [page, setPage] = useState(1)
  const load = useCallback((signal: AbortSignal) => getRelated(id, row.incidentId, page, signal), [id, row, page])
  const { data, error, retry } = useRead(load)
  return <Modal title="Related deliveries" onClose={close}>
    <strong>{row.eventType} · {row.endpoint.label}</strong>
    {row.reviewReason && <p>{row.reviewReason.replaceAll('_', ' ')}</p>}
    {error ? <p role="alert">{error} <Button onClick={retry}>Try again</Button></p>
      : !data ? <p role="status">Loading deliveries…</p>
      : data.items.map(item => <div className="related-delivery" key={item.deliveryId}>
        <Link to={deliveryPath(id, item.deliveryId)} state={{ deliveriesSearch: search }}>
          {item.replayOfDeliveryId ? 'Replay' : 'Original'} · <code>{item.deliveryId.slice(0, 8)}</code></Link>
        <Time value={item.createdAt} /><StatusBadge status={item.status} />
        {item.status === 'DeadLetter' && !item.deadLetterReadAt && 'Unread'}
      </div>)}
    {data && data.totalCount > data.pageSize && <div className="actions">
      <Button onClick={() => setPage(page - 1)} disabled={page === 1}>Previous</Button>
      <Button onClick={() => setPage(page + 1)} disabled={page * data.pageSize >= data.totalCount}>Next</Button>
    </div>}
  </Modal>
}
