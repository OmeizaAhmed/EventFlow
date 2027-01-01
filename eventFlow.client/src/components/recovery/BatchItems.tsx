import { useCallback, useLayoutEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, ChevronDown, ChevronRight } from 'lucide-react'
import { deliveryPath } from '../../api/overview'
import { batchPath, getAttempt } from '../../api/recovery'
import type { Items } from '../../api/recovery'
import { label, zone } from '../../recovery'
import type { Query } from '../../recovery'
import { CopyButton, CopyId } from '../Activity'
import { ResponseText } from '../AttemptHistory'
import { Button } from '../Controls'
import { DataTable } from '../DataTable'
import { HistoryFooter } from '../HistoryFooter'
import { useRead } from './hooks'
import { BatchBadge, ErrorBadge, ResultsMessage, Tabs, Time } from './Shared'

type Props = {
  id: string; items: Items; query: Query; busy: boolean; update: (changes: Partial<Query>) => void; retry: () => void
}

// Keep only the UI position of recent history entries. Never cache receiver responses.
const positions = new Map<string, { expanded?: string | null; top: number }>()

export function BatchItems({ id, items, query, busy, update, retry }: Props) {
  const location = useLocation()
  const { counts, batchId } = items
  const key = location.key
  const [saved] = useState(() => positions.get(location.state?.returnKey || key))
  const [selected, setSelected] = useState<string | null | undefined>(saved?.expanded)
  const expanded = selected === undefined && query.outcome === 'Failed' ? items.items[0]?.incidentId : selected
  useLayoutEffect(() => { window.scrollTo(0, saved?.top ?? 0) }, [saved])
  useLayoutEffect(() => () => {
    positions.set(key, { expanded, top: window.scrollY })
    if (positions.size > 30) positions.delete(positions.keys().next().value!)
  }, [expanded, key])
  const origin = { ...location.state, batchId, batchSearch: location.search, returnKey: key }
  const tabs = { '': counts.total, Delivered: counts.delivered, Failed: counts.failed,
    ...(counts.remaining || query.outcome === 'Remaining' ? { Remaining: counts.remaining } : {}),
    ...(counts.skipped || query.outcome === 'Skipped' ? { Skipped: counts.skipped } : {}),
    ...(query.outcome === 'Waiting' || query.outcome === 'Active' ? { [query.outcome]: items.totalCount } : {}) }
  return <>
    <Tabs view="items" query={query} counts={tabs} />
    <DataTable label="Replay deliveries" busy={busy} rows={items.items} rowKey={row => row.incidentId}
      empty={<ResultsMessage filtered={!!query.outcome || query.page > 1} reset={batchPath(id, batchId)}
        title="No deliveries in this replay" retry={retry} />}
      columns={[
        { key: 'event', heading: 'Event / Replay ID', cell: row => <div className="replay-disclosure">
          <button type="button" className="icon-button" aria-expanded={expanded === row.incidentId}
            aria-label={'Attempt details for ' + row.eventType + ' ' + row.incidentId.slice(0, 8)}
            aria-controls={expanded === row.incidentId ? 'attempt-' + row.incidentId : undefined}
            onClick={() => setSelected(expanded === row.incidentId ? null : row.incidentId)}>
            {expanded === row.incidentId ? <ChevronDown /> : <ChevronRight />}</button>
          <div className="replay-event"><strong><code>{row.eventType}</code></strong>
            {row.replayDeliveryId ? <CopyId value={row.replayDeliveryId} /> : <span className="muted">No replay ID</span>}
          </div></div> },
        { key: 'original', heading: 'Original ID', cell: row =>
          <Link to={deliveryPath(id, row.incidentId)} state={origin}><code>{row.incidentId.slice(0, 8)}</code></Link> },
        { key: 'result', heading: query.outcome === 'Failed' ? 'Last error' : 'Outcome', cell: row =>
          row.outcome === 'Failed' ? <ErrorBadge row={row} /> : <BatchBadge status={row.outcome} /> },
        { key: 'attempts', heading: 'Attempts', cell: row => row.attemptCount },
        { key: 'last', heading: 'Last attempt (' + zone + ')', cell: row => <Time value={row.lastAttemptAt} /> },
        { key: 'inspect', heading: 'Action', hideHeading: true, cell: row => row.replayDeliveryId ?
          <Link className="replay-link" state={origin} to={deliveryPath(id, row.replayDeliveryId)}>Inspect<ArrowUpRight /></Link> : '—' },
      ]}
      expandedRow={row => expanded === row.incidentId && <tr className="replay-expanded" id={'attempt-' + row.incidentId}>
        <td colSpan={6}><div className="replay-inspection">
          {row.replayDeliveryId && row.lastAttemptNumber && row.lastAttemptNumber > 0 ?
            <Latest id={id} replay={row.replayDeliveryId} number={row.lastAttemptNumber} />
            : <p>{row.skipReason?.replaceAll('_', ' ') || 'No attempt recorded.'}</p>}
          <div className="replay-current">
            {row.replayDeliveryId && <Link className="replay-link" state={origin} to={deliveryPath(id, row.replayDeliveryId)}>
              View all attempts<ArrowUpRight /></Link>}
            <span>Current recovery · {row.recovery ? label(row.recovery) : 'Needs review'}</span>
            {row.sourceId !== row.incidentId && <Link state={origin} to={deliveryPath(id, row.sourceId)}>Replay source</Link>}
          </div>
        </div></td>
      </tr>} />
    {!!items.items.length && items.totalCount > query.pageSize &&
      <HistoryFooter query={query} update={update} total={items.totalCount} label="Replay item pages" />}
  </>
}

function Latest({ id, replay, number }: { id: string; replay: string; number: number }) {
  const load = useCallback((signal: AbortSignal) => getAttempt(id, replay, number, signal), [id, replay, number])
  const { data, error, retry } = useRead(load)
  if (error) return <p role="alert">{error} <Button onClick={retry}>Try again</Button></p>
  if (!data) return <p role="status">Loading last attempt…</p>
  const attempt = data.items.find(a => a.attemptNumber === number)
  if (!attempt) return <p>Attempt unavailable. <Button onClick={retry}>Try again</Button></p>
  const body = attempt.responseBody
  return <>
    <div><strong>Last attempt</strong>
      <p>{attempt.errorMessage || (attempt.httpStatusCode ? 'HTTP ' + attempt.httpStatusCode : 'No response')}
        {' · Attempt ' + number + ' · ' + attempt.durationMilliseconds + ' ms'}</p>
    </div>
    <div className="replay-response attempt-response"><strong>Response body</strong>
      {body && <CopyButton value={body} label="Copy response body" success="Response copied" />}
      {body ? <pre className="payload-code" tabIndex={0} aria-label="Response body"><ResponseText body={body} /></pre>
        : <p>No response body recorded.</p>}
    </div>
  </>
}
