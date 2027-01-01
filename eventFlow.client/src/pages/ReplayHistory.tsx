import { useState } from 'react'
import { Link, useLoaderData } from 'react-router-dom'
import { ArrowDownWideNarrow, ArrowUpRight, CircleDot, RefreshCw, RotateCcw } from 'lucide-react'
import { batchPath, historyPath } from '../api/recovery'
import type { Target } from '../api/recovery'
import type { historyLoader } from '../replay-loaders'
import { batchStates, label, windowText, zone } from '../recovery'
import { canManageEvents } from '../delivery-details'
import { CopyId } from '../components/Activity'
import { Button } from '../components/Controls'
import { DataTable } from '../components/DataTable'
import { HistoryFooter } from '../components/HistoryFooter'
import { BulkReplay } from '../components/recovery/BulkReplay'
import { Choose, EndpointPicker, TimePicker } from '../components/recovery/Filters'
import { useRecoveryPage } from '../components/recovery/hooks'
import { AvailabilityNote, BatchBadge, Outcomes, ResultsMessage, Time } from '../components/recovery/Shared'

export function Component() {
  const { query, data, error } = useLoaderData<typeof historyLoader>()
  const { project, id, location, busy, reload, update, userId } = useRecoveryPage('history', query)
  const [selected, setSelected] = useState<Target>()
  const [open, setOpen] = useState(false)
  const { endpointId, status, startedFrom, startedBefore } = query
  const filtered = !!(endpointId || status || startedFrom || startedBefore || query.page > 1)
  const name = selected && selected.id === endpointId ? selected.name :
    data?.items.find(row => row.endpointId === endpointId)?.destinationLabel
  const state = { ...location.state, historySearch: location.search }
  return <div className="events-page recovery-page" aria-busy={busy}>
    <header className="overview-heading">
      <div className="project-caption"><h1>Replay history</h1><span className="event-count">{data?.totalCount.toLocaleString() ?? '—'}</span></div>
      <div className="overview-actions">
        <Button disabled={busy} onClick={reload}><RefreshCw className={busy ? 'spin' : ''} />Refresh</Button>
        {canManageEvents(project.role) && <Button variant="primary" disabled={!project.isActive || busy || !data?.availability?.previewEnabled}
          onClick={() => setOpen(true)} aria-haspopup="dialog"><RotateCcw />Bulk replay</Button>}
      </div>
    </header>
    {canManageEvents(project.role) && data && <AvailabilityNote availability={data.availability} />}
    <section className="activity-panel" aria-label="Replay history">
      <div className="replay-toolbar">
        <EndpointPicker id={id} selected={endpointId} name={name}
          select={target => { setSelected(target); update({ endpointId: target?.id }) }} />
        <Choose label="Batch status" icon={CircleDot} value={status || ''} change={status => update({ status })}
          choices={{ '': 'All statuses', ...Object.fromEntries(batchStates.map(s => [s, label(s)])) }} />
        <TimePicker history scope={{ from: startedFrom, before: startedBefore }}
          change={s => update({ startedFrom: s.from, startedBefore: s.before })} />
        <div className="push-end"><Choose label="Sort by start time" icon={ArrowDownWideNarrow}
          value={query.direction || 'desc'} choices={{ desc: 'Newest first', asc: 'Oldest first' }}
          change={direction => update({ direction })} /></div>
      </div>
      {(startedFrom || startedBefore) && <div className="replay-note">Started during {startedFrom && startedBefore
        ? windowText(startedFrom, startedBefore) : startedFrom ? 'from ' + startedFrom : 'before ' + startedBefore}
        <Link to={historyPath(id)} state={state}>Clear filters</Link></div>}
      <DataTable label="Replay batches" busy={busy} rows={data?.items ?? []} rowKey={row => row.batchId}
        empty={<ResultsMessage error={error} title="No replays yet" filtered={filtered} retry={reload} reset={historyPath(id)} />}
        columns={[
          { key: 'batch', heading: 'Endpoint / Batch ID', cell: row => <div className="replay-event">
            <Link state={state} to={batchPath(id, row.batchId)}><strong>{row.destinationLabel}</strong></Link>
            <CopyId value={row.batchId} />
            {row.parentBatchId && <Link state={state} to={batchPath(id, row.parentBatchId)}>From {row.parentBatchId.slice(0, 8)}</Link>}
          </div> },
          { key: 'time', heading: 'Started (' + zone + ')', cell: row => row.startedAt ?
            <Time value={row.startedAt} date /> : <span>Accepted <Time value={row.acceptedAt} /></span> },
          { key: 'actor', heading: 'Started by', cell: row => row.actorId === userId ? 'You' : row.actorName },
          { key: 'counts', heading: 'Outcome', cell: row => <Outcomes counts={row.counts} /> },
          { key: 'status', heading: 'Status', cell: row => <BatchBadge status={row.status} /> },
          { key: 'view', heading: 'Action', hideHeading: true, cell: row =>
            <Link className="replay-link" state={state} to={batchPath(id, row.batchId) + (row.counts.failed ? '?outcome=Failed' : '')}>
              {row.counts.failed ? 'View failures' : 'View details'}<ArrowUpRight /></Link> },
        ]} />
      {!!data?.items.length && <HistoryFooter label="Replay history pages" query={query} update={update} total={data.totalCount} />}
    </section>
    {open && <BulkReplay id={id} scope={{ endpointId }} name={name} close={changed => { setOpen(false); if (changed) reload() }} />}
  </div>
}
