import { useState } from 'react'
import { Link, useLoaderData, useLocation } from 'react-router-dom'
import { Info, RotateCcw, Webhook } from 'lucide-react'
import type { batchLoader } from '../replay-loaders'
import type { BatchDetail } from '../api/recovery'
import { approveDestination, batchPath } from '../api/recovery'
import { canManageEvents } from '../delivery-details'
import { label, speeds, terminal, totalText, windowText, zone } from '../recovery'
import { Button } from '../components/Controls'
import { Modal } from '../components/Overlay'
import { BatchItems } from '../components/recovery/BatchItems'
import { BulkReplay } from '../components/recovery/BulkReplay'
import { AvailabilityNote, BatchBadge, ResultsMessage, Time } from '../components/recovery/Shared'
import { useProgress, useRecoveryPage, useReplayCommand } from '../components/recovery/hooks'

export function Component() {
  const result = useLoaderData<typeof batchLoader>()
  const location = useLocation()
  return <Details key={location.key} {...result} />
}

function Details({ query, data, error, batchId }: Awaited<ReturnType<typeof batchLoader>>) {
  const { project, id, location, userId, update, busy, reload } = useRecoveryPage('items', query)
  const { detail, items, error: issue, retry } = useProgress(id, batchId, data ?? undefined, query)
  const [parent, setParent] = useState<BatchDetail>()
  const [review, setReview] = useState<BatchDetail>()
  const path = batchPath(id, batchId)
  if (error || !detail || !items) return <ResultsMessage error={error || issue || 'Batch unavailable.'}
    retry={reload} reset={path} title="Replay" filtered={false} />
  const { batch, destination, criteria, eligibleForRetry, followUpBatchIds } = detail
  const { counts } = batch
  const canManage = canManageEvents(project.role)
  const active = project.isActive && destination.projectActive && destination.isActive
  const done = terminal(batch.status)
  const rate = Object.entries(speeds).find(([, value]) => value === criteria.attemptsPerSecond)?.[0]
  const state = { incidentSearch: location.state?.incidentSearch, historySearch: location.state?.historySearch }
  const recovered = query.outcome === 'Failed' && items.totalCount > 0 && items.totalCount === items.items.length &&
    items.items.every(i => i.recovery === 'Recovered')
  return <div className="events-page recovery-page" aria-busy={busy}>
    <header className="overview-heading">
      <div className="project-caption"><h1>{batch.destinationLabel} replay</h1><BatchBadge status={batch.status} /></div>
      <div className="overview-actions">
        {done && canManage && eligibleForRetry > 0 &&
          <Button variant="primary" onClick={() => setParent(detail)} disabled={!active || busy || !detail.availability?.previewEnabled} aria-haspopup="dialog">
            <RotateCcw />Replay {totalText(eligibleForRetry, 'failed delivery')}</Button>}
      </div>
    </header>
    {issue && <p role="alert">{issue} <Button onClick={retry}>Try again</Button></p>}
    {(canManage || !done) && <AvailabilityNote availability={detail.availability} />}
    <section className="activity-panel replay-summary" aria-label="Batch details">
      <div><span><Webhook /><code>{destination.url}</code>{destination.changed && ' · Current URL'}</span>
        <span>{batch.startedAt ? 'Started' : 'Requested'} by {batch.actorId === userId ? 'you' : batch.actorName}
          {' · '}<Time value={batch.startedAt || batch.acceptedAt} /> {zone}</span></div>
      <div><span>{criteria.timeField === 'createdAt' ? 'Created' : 'Dead-lettered'} {windowText(criteria.from, criteria.before)}</span>
        <span>{rate && rate + ' · '}{criteria.attemptsPerSecond}/sec</span></div>
      {(criteria.eventType || criteria.eventId || criteria.recovery) && <div>
        {criteria.eventType && <code>{criteria.eventType}</code>}{criteria.eventId && <code>Event {criteria.eventId}</code>}
        {criteria.recovery && label(criteria.recovery)}</div>}
      {(batch.parentBatchId || followUpBatchIds.length > 0) && <div>
        {batch.parentBatchId && <Link to={batchPath(id, batch.parentBatchId)} state={state}>Parent {batch.parentBatchId.slice(0, 8)}</Link>}
        {followUpBatchIds.map(child => <Link key={child} to={batchPath(id, child)} state={state}>Follow-up {child.slice(0, 8)}</Link>)}
      </div>}
      {batch.status === 'Blocked' ? <div className="replay-info warning" role="status">
        <span>Replay blocked · {batch.blockReason?.replaceAll('_', ' ')} · {counts.remaining} remaining</span>
        {canManage && batch.blockReason === 'destination_changed' && active &&
          <Button onClick={() => setReview(detail)}>Review destination</Button>}
      </div> : !done && <div role="status">{counts.completed} of {counts.total} complete</div>}
      {!active && canManage && <p>Activate the project and endpoint before replaying deliveries.</p>}
    </section>
    <section className="activity-panel" aria-label="Replay outcomes">
      <BatchItems id={id} items={items} query={query} update={update} busy={busy} retry={retry} />
      {done && !!counts.failed && <div className="replay-note"><Info />
        {recovered ? 'All failures recovered' : eligibleForRetry ?
          totalText(eligibleForRetry, 'failed delivery') + ' eligible for retry. The ' + counts.delivered + ' delivered events will stay untouched.'
          : 'No failures are currently eligible for retry.'}</div>}
    </section>
    {parent && <BulkReplay id={id} parent={parent} close={changed => { setParent(undefined); if (changed) retry() }} />}
    {review && <DestinationReview id={id} detail={review} close={() => { setReview(undefined); retry() }} />}
  </div>
}

function DestinationReview({ id, detail, close }: { id: string; detail: BatchDetail; close: () => void }) {
  const [key] = useState(() => crypto.randomUUID())
  const { busy, run, failure } = useReplayCommand()
  return <Modal title="Approve changed destination?" className="bulk-replay" onClose={close} locked={busy}>
    <div className="review-target"><Webhook /><div><strong>{detail.batch.destinationLabel}</strong>
      <br /><code>{detail.destination.url}</code></div></div>
    <p>Resume this batch and send the {totalText(detail.batch.counts.remaining, 'remaining delivery')} to this URL?
      Completed deliveries will stay untouched.</p>
    {failure && <p role="alert" className="error-text">{failure.text}</p>}
    <div className="actions"><Button disabled={busy} onClick={close}>{failure?.refresh ? 'Refresh batch' : 'Cancel'}</Button>
      <Button variant="primary" busy={busy} disabled={failure?.refresh}
        onClick={() => run(signal => approveDestination(id, detail, key, signal), close, true)}>
        {failure?.uncertain ? 'Retry approval' : 'Approve and resume'}</Button></div>
  </Modal>
}
