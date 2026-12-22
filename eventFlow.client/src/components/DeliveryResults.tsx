import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { ArrowDownWideNarrow, ChevronDown, Search, Webhook, X } from 'lucide-react'
import { endpointName } from '../api/overview'
import type { Delivery, Endpoint, Page } from '../api/overview'
import { Button } from './Controls'
import { DeliveryHistory } from './DeliveryHistory'
import { EmptyState, ErrorState } from './Feedback'
import { HistoryFooter } from './HistoryFooter'
import { validId } from '../delivery-history'
import type { DeliveryQuery } from '../delivery-history'
import '../events.css'
import '../deliveries.css'

type FilterProps = {
  query: DeliveryQuery
  endpoints: Endpoint[] | null
  update: (changes: Partial<DeliveryQuery>) => void
  busy: boolean
  fixedEndpoint?: string
}

export function DeliveryFilters({ query, endpoints, update, busy, fixedEndpoint }: FilterProps) {
  const input = useRef<HTMLInputElement>(null)
  const [eventId, setEventId] = useState(query.eventId)
  const [endpointId, setEndpointId] = useState(query.endpointId)
  const [submitted, setSubmitted] = useState(false)
  const [applied, setApplied] = useState(query)
  if (applied.eventId !== query.eventId || applied.endpointId !== query.endpointId) {
    setApplied(query)
    setEventId(query.eventId)
    setEndpointId(query.endpointId)
    setSubmitted(false)
  }
  const invalid = !validId(eventId.trim()) && (submitted || eventId === query.eventId)
  const unavailable = endpointId && !endpoints?.some(e => e.endpointId === endpointId)
  function apply(event: FormEvent) {
    event.preventDefault()
    setSubmitted(true)
    if (!validId(eventId.trim())) {
      input.current?.focus()
      return
    }
    setEventId(eventId.trim())
    update({ eventId: eventId.trim(), endpointId, page: 1 })
  }
  return <div className="event-toolbar delivery-toolbar">
    <form role="search" aria-label="Filter deliveries" onSubmit={apply}>
      <div className="event-filter">
        <Search />
        <input ref={input} aria-label="Filter by event ID" placeholder="Filter by event ID"
          autoComplete="off" spellCheck={false} value={eventId} onChange={e => setEventId(e.target.value)}
          aria-invalid={invalid} aria-describedby={invalid ? 'event-id-error' : undefined} />
        {eventId && <button className="icon-button" type="button" aria-label="Clear event ID"
          onClick={() => {
            setEventId('')
            input.current?.focus()
            if (query.eventId) update({ eventId: '' })
          }}><X /></button>}
      </div>
      {!fixedEndpoint && <div className="endpoint-filter">
        <Webhook />
        <select aria-label="Filter by endpoint" value={endpointId}
          disabled={!endpoints && !endpointId} onChange={e => setEndpointId(e.target.value)}>
          <option value="">All endpoints</option>
          {unavailable && <option value={endpointId}>{endpointId}</option>}
          {endpoints?.map(endpoint => <option key={endpoint.endpointId} value={endpoint.endpointId}>
            {endpointName(endpoint)} · {endpoint.endpointId.slice(0, 8)}
          </option>)}
        </select>
        <ChevronDown />
      </div>}
      <Button type="submit" variant="primary" disabled={busy}>Apply</Button>
      {invalid && <span className="error-text" id="event-id-error" role="alert">
        Enter the full event ID, including hyphens.
      </span>}
    </form>
    <span className="event-order"><ArrowDownWideNarrow />Newest first</span>
  </div>
}

type ResultProps = FilterProps & {
  deliveries: Page<Delivery> | null
  invalid: boolean
  reload: () => void
}

export function DeliveryResults({ query, deliveries, endpoints, invalid, busy, reload, update, fixedEndpoint }: ResultProps) {
  const { projectId } = useParams()
  const clear = () => update({ status: '', eventId: '', endpointId: '', page: 1 })
  if (invalid) return <ErrorState title="Invalid delivery filters">
    <p>{fixedEndpoint ? 'Check the status and event ID in the link.' : 'Check the status, event ID and endpoint ID in the link.'}</p>
    <Button onClick={clear}>Clear filters</Button>
  </ErrorState>
  if (!deliveries) return <ErrorState title="Could not load deliveries">
    <Button disabled={busy} onClick={reload}>Try again</Button>
  </ErrorState>
  if (deliveries.items.length) return <>
    <DeliveryHistory projectId={projectId!} endpoints={endpoints ?? []} rows={deliveries.items} fixedEndpoint={fixedEndpoint} />
    <HistoryFooter label="Delivery history pages" total={deliveries.totalCount} query={query} update={update} />
  </>
  if (deliveries.totalCount) return <EmptyState title="No deliveries on this page">
    <Button onClick={() => update({ page: 1 })}>Go to first page</Button>
  </EmptyState>
  if (query.status || query.eventId || query.endpointId) return <EmptyState title="No matching deliveries">
    <Button onClick={clear}>Clear filters</Button>
  </EmptyState>
  return <EmptyState title="No deliveries recorded yet">
    <p>Deliveries will appear here when events are sent to subscribed endpoints.</p>
  </EmptyState>
}
