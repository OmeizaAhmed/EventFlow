import { useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLoaderData, useNavigation, useOutletContext, useRevalidator, useSearchParams } from 'react-router-dom'
import {
  Activity, ArrowDownWideNarrow, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight,
  ListChecks, RefreshCw, Search, Send, Webhook, X,
} from 'lucide-react'
import type { Project } from '../api/client'
import { projectBase } from '../api/overview'
import type { eventsLoader } from '../overview-loaders'
import { eventParams, eventTypeLimit, maxPage, pageSizes } from '../event-history'
import type { EventQuery } from '../event-history'
import { EventsTable } from '../components/Activity'
import { Button } from '../components/Controls'
import { OverviewAction } from '../components/OverviewAction'
import { documentationUrl } from '../components/navigation'
import '../events.css'

type QueryProps = { query: EventQuery; update: (changes: Partial<EventQuery>) => void }

function EventFilter({ query, update }: QueryProps) {
  const input = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(query.eventType)
  const [applied, setApplied] = useState(query.eventType)
  // Sync back/forward navigation without remounting the focused field.
  if (applied !== query.eventType) {
    setApplied(query.eventType)
    setDraft(query.eventType)
  }
  const invalid = draft.trim().length > eventTypeLimit
  function apply(event: FormEvent) {
    event.preventDefault()
    if (!invalid) {
      setDraft(draft.trim())
      update({ eventType: draft.trim(), page: 1 })
    }
  }
  return <div className="event-toolbar">
    <form role="search" aria-label="Filter events" onSubmit={apply}>
      <div className="event-filter">
        <Search aria-hidden="true" />
        <input ref={input} aria-label="Filter by exact event type" placeholder="Filter by exact event type"
          autoComplete="off" spellCheck={false} value={draft} onChange={e => setDraft(e.target.value)}
          aria-invalid={invalid} aria-describedby={invalid ? 'event-type-error' : undefined} />
        {(draft || query.eventType) && <button type="button" className="icon-button" aria-label="Clear event type"
          onClick={() => {
            setDraft('')
            input.current?.focus()
            if (query.eventType) update({ eventType: '' })
          }}><X /></button>}
      </div>
      <Button type="submit">Apply</Button>
      {invalid && <span className="error-text" role="alert" id="event-type-error">
        Use at most {eventTypeLimit} characters.
      </span>}
    </form>
    <span className="event-order"><ArrowDownWideNarrow />Newest first</span>
  </div>
}

function HistoryFooter({ query, update, total }: QueryProps & { total: number }) {
  const { page, pageSize } = query
  const start = (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, total)
  return <footer className="event-footer">
    <label>Rows per page
      <span>
        <select value={pageSize} onChange={e => update({ pageSize: Number(e.target.value) })}>
          {pageSizes.map(size => <option key={size}>{size}</option>)}
        </select>
        <ChevronDown aria-hidden="true" />
      </span>
    </label>
    <nav aria-label="Event history pages">
      <span role="status">{start.toLocaleString()}–{end.toLocaleString()} of {total.toLocaleString()}</span>
      <Button aria-label="Previous page" disabled={page === 1} onClick={() => update({ page: page - 1 })}>
        <ChevronLeft />
      </Button>
      <Button aria-label="Next page" disabled={end >= total || page >= maxPage} onClick={() => update({ page: page + 1 })}>
        <ChevronRight />
      </Button>
    </nav>
  </footer>
}

function NoEvents({ projectId }: { projectId: string }) {
  return <section className="panel no-events">
    <div className="event-illustration" aria-hidden="true">
      <Activity />
      <svg viewBox="0 0 100 112" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M0 56H98 M29 56Q45 56 45 40V15Q45 4 56 4H98 M29 56Q45 56 45 72V97Q45 108 56 108H98" />
        <path d="m92 0 6 4-6 4m0 44 6 4-6 4m0 44 6 4-6 4" />
      </svg>
      <div><Webhook /><Webhook /><Webhook /></div>
    </div>
    <h2>No events yet</h2>
    <p>Publish an event with a live API key to see it here.<br />Expand any event to check delivery results.</p>
    <div className="setup-links">
      <Link className="button secondary" to={projectBase(projectId) + '#setup-heading'}>
        <ListChecks />View setup guide
      </Link>
      <a href={documentationUrl + '#dashboard-api'} target="_blank" rel="noreferrer">
        API documentation<ArrowUpRight />
      </a>
    </div>
  </section>
}

function NoResults({ query, total, update }: QueryProps & { total: number }) {
  return <div className="state" role="status">
    <Search />
    <h2>{total ? 'No events on this page' : 'No matching events'}</h2>
    {!total && <p>No events matched <code>{query.eventType}</code>.</p>}
    <Button onClick={() => update(total ? { page: 1 } : { eventType: '' })}>
      {total ? 'Go to first page' : 'Clear filter'}
    </Button>
  </div>
}

export default function Events() {
  const project = useOutletContext<Project>()
  const { query, events, endpoints } = useLoaderData<typeof eventsLoader>()
  const [, setParams] = useSearchParams()
  const [publishing, setPublishing] = useState(false)
  const refresh = useRevalidator()
  const navigation = useNavigation()
  const pending = refresh.state !== 'idle' || navigation.state !== 'idle'
  const reload = () => void refresh.revalidate()
  const update = (changes: Partial<EventQuery>) => setParams(eventParams(query, changes))
  const empty = events?.totalCount === 0 && !query.eventType
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    // The paging controls sit below the results, often several screens down.
    if (heading.current && window.scrollY > 0) {
      heading.current.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [query.page, query.pageSize])

  return <div className="events-page" aria-busy={pending}>
    <header className="overview-heading">
      <div className="project-caption">
        <h1 ref={heading} tabIndex={-1}>Events</h1>
        {events && <span className="event-count">{events.totalCount.toLocaleString()}</span>}
      </div>
      <div className="overview-actions">
        <Button disabled={pending} onClick={reload}>
          <RefreshCw className={pending ? 'spin' : undefined} />Refresh
        </Button>
        <Button variant="primary" disabled={!project.isActive} onClick={() => setPublishing(true)}>
          <Send />Publish event
        </Button>
      </div>
    </header>
    {pending && <span className="sr-only" role="status">Updating events…</span>}
    {!project.isActive && <p>Publishing is unavailable while this project is inactive.</p>}
    {empty ? <NoEvents projectId={project.projectId} /> : (
      <section className="activity-panel event-history" aria-label="Event history">
        <EventFilter query={query} update={update} />
        {events && events.items.length > 0 && <>
          {!endpoints && <p className="read-error" role="status">
            Endpoint names are unavailable. Showing IDs. <Button onClick={reload}>Try again</Button>
          </p>}
          <EventsTable projectId={project.projectId} endpoints={endpoints ?? []} rows={events.items}
            expandFirst showDetails />
          <HistoryFooter query={query} update={update} total={events.totalCount} />
        </>}
        {events?.items.length === 0 && <NoResults query={query} update={update} total={events.totalCount} />}
      </section>
    )}
    {publishing && <OverviewAction project={project} action="Publish event"
      onClose={() => setPublishing(false)}
      refresh={() => update({ eventType: '', page: 1 })} />}
  </div>
}
