import { useLayoutEffect, useRef } from 'react'
import { Link, useLoaderData, useNavigation, useOutletContext, useRevalidator, useSearchParams } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import type { Project } from '../api/client'
import { Button } from '../components/Controls'
import { DeliveryFilters, DeliveryResults } from '../components/DeliveryResults'
import { MarkAllDeadLettersRead } from '../components/MarkAllDeadLettersRead'
import { StatusBadge } from '../components/Feedback'
import { canManageEvents } from '../delivery-details'
import { deliveryParams } from '../delivery-history'
import type { DeliveryQuery } from '../delivery-history'
import type { deliveriesLoader } from '../overview-loaders'

export default function Deliveries() {
  const project = useOutletContext<Project>()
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
      <div className="overview-actions">
        {query.status === 'DeadLetter' && canManageEvents(project.role) &&
          <MarkAllDeadLettersRead project={project} busy={busy} reload={reload} />}
        <Button aria-disabled={busy} onClick={busy ? undefined : reload}>
          <RefreshCw className={busy ? 'spin' : undefined} />Refresh
        </Button>
      </div>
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
