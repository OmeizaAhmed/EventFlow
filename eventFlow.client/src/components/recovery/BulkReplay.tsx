import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowRight, Info, TriangleAlert, Webhook } from 'lucide-react'
import { batchPath, confirmReplay, historyPath, previewReplay } from '../../api/recovery'
import type { BatchDetail, Preview } from '../../api/recovery'
import { label, previewBody, speeds, terminal, totalText, windowText } from '../../recovery'
import type { Scope, Speed } from '../../recovery'
import { Button } from '../Controls'
import { Modal } from '../Overlay'
import { EndpointPicker, EventType, TimePicker, Choose } from './Filters'
import { AvailabilityNote, BatchBadge, Outcomes } from './Shared'
import { useProgress, useReplayCommand } from './hooks'

type Props = {
  id: string; scope?: Scope; name?: string; matches?: number; parent?: BatchDetail; preset?: string
  close: (changed: boolean) => void
}
const rates = Object.fromEntries(Object.entries(speeds).map(([name, rate]) => [name, name + ' · ' + rate + '/sec']))

// A refresh discards the in-memory operation key. Save just a reminder for this tab.
function pending(id: string, value?: boolean) {
  const name = 'eventflow.replay.pending.' + id
  try {
    if (value === true) sessionStorage.setItem(name, '1')
    if (value === false) sessionStorage.removeItem(name)
    return !!sessionStorage.getItem(name)
  } catch { return false }
}

export function BulkReplay({ id, scope = {}, name, matches, parent, close, preset }: Props) {
  const [selection, setSelection] = useState<Scope>(scope.from || scope.range ? scope : { ...scope, range: '3h' })
  const [endpoint, setEndpoint] = useState(name)
  const [speed, setSpeed] = useState<Speed>('Standard')
  const [preview, setPreview] = useState<Preview>()
  const [batchId, setBatchId] = useState<string>()
  const [source, setSource] = useState(parent)
  const [remind, setRemind] = useState(() => pending(id))
  const fixedPreset = selection.from === scope.from && selection.before === scope.before ? preset : undefined
  const command = useReplayCommand()
  const location = useLocation()
  const state = { incidentSearch: location.state?.incidentSearch, historySearch: location.state?.historySearch,
    ...(location.pathname.endsWith('/deliveries') ? { incidentSearch: location.search }
    : location.pathname === historyPath(id) ? { historySearch: location.search } : {}) }
  const [accepted, setAccepted] = useState(false)
  const cancel = () => close(accepted)
  const change = (value: Scope) => { command.clear(); setSelection({ ...selection, ...value }) }
  const valid = source || (selection.endpointId && (selection.range || selection.from && selection.before)
    && (!selection.eventType || selection.eventType.trim()))
  const check = () => command.run(signal => previewReplay(id, previewBody(selection, speed, source?.batch.batchId), signal), setPreview)

  if (batchId) return <Progress id={id} batchId={batchId} state={state} close={cancel}
    followUp={detail => { setSource(detail); setBatchId(undefined); setPreview(undefined) }} />
  if (preview) return <Review id={id} preview={preview} close={cancel} back={() => setPreview(undefined)}
    start={batch => { setAccepted(true); setBatchId(batch) }} />

  return <Modal title={source ? 'Replay failed deliveries' : 'Bulk replay'} className="bulk-replay" onClose={cancel}>
    {remind && <div role="alert">A previous confirmation may have succeeded.
      {' '}<Link to={historyPath(id)} onClick={cancel}>Check replay history</Link> before starting a new batch.
      <Button onClick={() => { pending(id, false); setRemind(false) }}>I checked history</Button></div>}
    {source && <p><strong>{source.batch.destinationLabel}</strong> · Batch <code>{source.batch.batchId.slice(0, 8)}</code>
      <br />Only failed deliveries still eligible will be included in the new batch.</p>}
    <fieldset className="replay-fields" disabled={command.busy}>
      {!source && <>
        <div className="field">Endpoint<EndpointPicker id={id} required selected={selection.endpointId}
          name={endpoint} select={t => { setEndpoint(t?.name); change({ endpointId: t?.id }) }} /></div>
        <EventType value={selection.eventType} change={eventType => change({ eventType })} />
        <div className="field">{selection.timeField === 'createdAt' ? 'Created' : 'Dead-lettered'} during
          <TimePicker scope={selection} required change={change} preset={fixedPreset} /></div>
      </>}
      <div className="field">Replay speed<Choose label="Replay speed" choices={rates} value={speed}
        change={s => { command.clear(); setSpeed(s as Speed) }} /></div>
    </fieldset>
    {!source && <>
      {selection.from && selection.before && !fixedPreset && <p className="muted">{windowText(selection.from, selection.before)}</p>}
      {selection.eventId && <p>Event <code>{selection.eventId}</code></p>}
      {selection.recovery && <p>Recovery · {label(selection.recovery)}</p>}
      <div className="replay-info"><Info />{matches !== undefined && selection === scope && scope.endpointId
        ? 'Includes all ' + matches.toLocaleString() + ' matches across all pages.'
        : 'Preview checks matching deliveries across all pages.'}</div>
    </>}
    {command.failure && <p className="error-text" role="alert">{command.failure.text}</p>}
    <div className="actions"><Button onClick={cancel}>Cancel</Button>
      <Button variant="primary" disabled={!valid || remind} busy={command.busy} onClick={check}>Preview replay<ArrowRight /></Button></div>
  </Modal>
}

function Review({ id, preview: p, close, back, start }: {
  id: string; preview: Preview; close: () => void; back: () => void; start: (id: string) => void
}) {
  const [key] = useState(() => crypto.randomUUID())
  const [expired, setExpired] = useState(false)
  const { failure, run, busy } = useReplayCommand()
  useEffect(() => {
    if (!p.expiresAt) return
    const timer = window.setTimeout(() => setExpired(true), Date.parse(p.expiresAt) - Date.parse(p.asOf))
    return () => window.clearTimeout(timer)
  }, [p])
  const action = 'Replay ' + totalText(p.eligible)
  useEffect(() => {
    if (failure && !failure.uncertain) pending(id, false)
  }, [id, failure])
  const confirm = () => {
    pending(id, true)
    void run(signal => confirmReplay(id, p.previewId!, key, signal), r => {
      pending(id, false)
      start(r.batchId)
    }, true)
  }
  const unavailable = !p.availability?.acceptanceEnabled || !p.eligible || !p.previewId || !p.endpoint.isActive ||
    failure?.refresh || expired && !failure?.uncertain
  return <Modal title={p.eligible ? action + '?' : 'No eligible deliveries'} onClose={close} locked={busy} className="bulk-replay">
    <div className="review-target"><Webhook /><div><strong>{p.endpoint.label}</strong><br /><code>{p.endpointUrl}</code></div></div>
    <div>{p.timeField === 'createdAt' ? 'Created' : 'Dead-lettered'} · {windowText(p.from, p.before)}
      <p className="muted">{p.eventType || 'All event types'} · {p.attemptsPerSecond}/sec
        {p.recovery && ' · ' + label(p.recovery)}{p.eventId && <> · <code>{p.eventId}</code></>}</p>
      {p.parentBatchId && <p>Failures from batch <code>{p.parentBatchId.slice(0, 8)}</code></p>}
    </div>
    <div className="replay-stats"><span><b>{p.eligible}</b> eligible</span>
      <span><b>{p.excluded.alreadyRecovered}</b> recovered</span><span><b>{p.excluded.inProgress}</b> in progress</span>
      {!!p.excluded.needsReview && <span><b>{p.excluded.needsReview}</b> need review</span>}</div>
    {p.warnings.map(warning => <div className="replay-info warning" key={warning}><TriangleAlert />{warning}</div>)}
    <AvailabilityNote availability={p.availability} />
    {expired && !failure?.uncertain && <p role="alert">This preview expired. Go back to check matches again.</p>}
    {failure && <p className="error-text" role="alert">{failure.text}</p>}
    <div className="actions">
      {failure?.uncertain ? <Link to={historyPath(id)} onClick={close}>View replay history</Link> : <Button disabled={busy} onClick={back}>Back</Button>}
      <Button variant="primary" disabled={unavailable} busy={busy} onClick={confirm}>
        {failure?.uncertain ? 'Retry confirmation' : action}</Button>
    </div>
  </Modal>
}

function Progress({ id, batchId, state, close, followUp }: {
  id: string; batchId: string; state: { historySearch?: string }; close: () => void; followUp: (detail: BatchDetail) => void
}) {
  const { detail, error, retry } = useProgress(id, batchId)
  const batch = detail?.batch
  const done = !!batch && terminal(batch.status)
  const blocked = batch?.status === 'Blocked'
  const eligible = done && detail?.availability?.previewEnabled && detail.destination.isActive && detail.destination.projectActive ? detail.eligibleForRetry : 0
  const path = batchPath(id, batchId)
  const title = blocked ? 'Replay blocked' : done ? 'Replay complete' : batch?.status === 'Queued' ? 'Replay queued' : 'Replay in progress'
  return <Modal title={title} onClose={close} className="bulk-replay">
    {error && <p role="alert">{error} <Button onClick={retry}>Try again</Button></p>}
    {!batch && !error && <p role="status">Loading progress…</p>}
    {batch && <>
      <div className="progress-heading" role="status"><strong>{batch.destinationLabel}</strong>
        {done || blocked ? <BatchBadge status={batch.status} />
          : Math.floor(batch.counts.completed * 100 / batch.counts.total) + '% complete'}</div>
      <Outcomes counts={batch.counts} progress={!done} />
      {blocked ? <p>{batch.blockReason?.replaceAll('_', ' ')} · <Link state={state} to={path}>Review batch</Link></p>
        : !done && detail?.availability?.reason === 'replay_dispatch_paused' ? <AvailabilityNote availability={detail.availability} />
        : !done ? <p className="muted">Replay continues if you close this window.</p>
        : !!eligible && <p className="muted">Only {totalText(eligible)} still eligible for retry will be included.</p>}
    </>}
    <div className="actions">
      {done && batch?.counts.failed ? <Link to={path + '?outcome=Failed'} state={state}>View failures</Link>
        : <Link to={{ pathname: historyPath(id), search: state.historySearch }} state={state} onClick={close}>View replay history</Link>}
      {eligible && detail ? <Button variant="primary" onClick={() => followUp(detail)}>Replay {totalText(eligible, 'failed delivery')}</Button>
        : <Button onClick={close}>Close</Button>}
    </div>
  </Modal>
}
