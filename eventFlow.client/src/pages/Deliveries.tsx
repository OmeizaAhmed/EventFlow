import { useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLoaderData, useNavigation, useParams, useRevalidator, useSearchParams } from 'react-router-dom'
import { ArrowDownWideNarrow, ChevronDown, RefreshCw, Search, Webhook, X } from 'lucide-react'
import { endpointName } from '../api/overview'
import type { Delivery, Endpoint, Page } from '../api/overview'
import { Button } from '../components/Controls'
import { DeliveryHistory } from '../components/DeliveryHistory'
import { EmptyState, ErrorState, StatusBadge } from '../components/Feedback'
import { HistoryFooter } from '../components/HistoryFooter'
import { deliveryParams, validId } from '../delivery-history'
import type { DeliveryQuery } from '../delivery-history'
import type { deliveriesLoader } from '../overview-loaders'
import '../events.css'
import '../deliveries.css'

type FilterProps = {
  query: DeliveryQuery
  endpoints: Endpoint[] | null
  update: (changes: Partial<DeliveryQuery>) => void
  busy: boolean
}

function DeliveryFilters({ query, endpoints, update, busy }: FilterProps) {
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
      <div className="endpoint-filter">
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
      </div>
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

function DeliveryResults({ query, deliveries, endpoints, invalid, busy, reload, update }: ResultProps) {
  const { projectId } = useParams()
  const clear = () => update({ status: '', eventId: '', endpointId: '', page: 1 })
  if (invalid) return <ErrorState title="Invalid delivery filters">
    <p>Check the status, event ID and endpoint ID in the link.</p>
    <Button onClick={clear}>Clear filters</Button>
  </ErrorState>
  if (!deliveries) return <ErrorState title="Could not load deliveries">
    <Button disabled={busy} onClick={reload}>Try again</Button>
  </ErrorState>
  if (deliveries.items.length) return <>
    <DeliveryHistory projectId={projectId!} endpoints={endpoints ?? []} rows={deliveries.items} />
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

export default function Deliveries() {
  const { query, invalid, deliveries, endpoints, groups, total } = useLoaderData<typeof deliveriesLoader>()
  const [, setParams] = useSearchParams()
  const update = (changes: Partial<DeliveryQuery>) => setParams(deliveryParams(query, changes))
  const refresh = useRevalidator()
  const navigation = useNavigation()
  const busy = refresh.state !== 'idle' || navigation.state !== 'idle'
  const reload = () => void refresh.revalidate()
  const missingCounts = total === undefined || groups.some(g => g.count === undefined)
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (window.scrollY > 0) {
      heading.current?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [query.page, query.pageSize])

  return <div className="events-page deliveries-page" aria-busy={busy}>
    <header className="overview-heading">
      <div className="project-caption">
        <h1 tabIndex={-1} ref={heading}>Deliveries</h1>
        <span className="event-count"><span className="sr-only">Project total </span>{total?.toLocaleString() ?? '—'}</span>
      </div>
      <Button aria-disabled={busy} onClick={busy ? undefined : reload}>
        <RefreshCw className={busy ? 'spin' : undefined} />Refresh
      </Button>
    </header>
    {busy && <span role="status" className="sr-only">Updating deliveries…</span>}
    <section className="activity-panel" aria-label="Deliveries">
      <nav className="delivery-statuses" aria-label="Filter by delivery status">
        <Link to={{ search: deliveryParams(query, { status: '' }).toString() }}
          aria-current={!query.status ? 'page' : undefined}>All</Link>
        {groups.map(({ status, count }) => <Link key={status}
          to={{ search: deliveryParams(query, { status }).toString() }}
          aria-current={status === query.status ? 'page' : undefined}>
          <StatusBadge status={status} compact />
          <span className="muted">{count?.toLocaleString() ?? '—'}</span>
        </Link>)}
      </nav>
      <DeliveryFilters query={query} endpoints={endpoints} update={update} busy={busy} />
      {deliveries && (!endpoints || missingCounts) &&
        <p className="read-error" role="status">
          {!endpoints ? 'Endpoint names are unavailable. Showing IDs.' : 'Some delivery counts are unavailable.'}{' '}
          <Button disabled={busy} onClick={reload}>Try again</Button>
        </p>}
      <DeliveryResults query={query} deliveries={deliveries} endpoints={endpoints} invalid={invalid}
        busy={busy} reload={reload} update={update} />
    </section>
  </div>
}
