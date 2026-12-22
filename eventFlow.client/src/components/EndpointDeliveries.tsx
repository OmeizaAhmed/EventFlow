import { useLayoutEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowDown, ArrowUpRight, ChevronRight } from 'lucide-react'
import { deliveryPath } from '../api/overview'
import type { Delivery, Endpoint, Page } from '../api/overview'
import { statuses } from '../delivery-history'
import type { DeliveryQuery } from '../delivery-history'
import { endpointDeliveryParams } from '../endpoint-details'
import { CopyId } from './Activity'
import { Button } from './Controls'
import { DeliveryFilters, DeliveryResults } from './DeliveryResults'
import { EmptyState, ErrorState, StatusBadge } from './Feedback'

type Props = { endpoint: Endpoint; deliveries: Page<Delivery> | null; busy: boolean; reload: () => void }
const recentDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
})

export function RecentDeliveries({ projectId, endpoint, deliveries, busy, reload }: Props & { projectId: string }) {
  const { state } = useLocation()
  return <section className="activity-panel recent-deliveries">
    <header>
      <h2>Recent deliveries</h2>
      <Link className="event-details-link" to="?tab=deliveries" state={state}>View all <ArrowUpRight /></Link>
    </header>
    {!deliveries ? <ErrorState title="Could not load recent deliveries">
      <Button disabled={busy} onClick={reload}>Try again</Button>
    </ErrorState> : !deliveries.items.length ? <EmptyState title="No deliveries recorded for this endpoint" /> :
      <table>
        <caption className="sr-only">Recent deliveries, newest first</caption>
        <thead><tr>
          <th scope="col">Event type</th><th scope="col">Delivery ID</th>
          <th scope="col">Status</th><th scope="col">Attempts</th>
          <th scope="col" aria-sort="descending">Created <ArrowDown /></th>
          <th scope="col"><span className="sr-only">Delivery details</span></th>
        </tr></thead>
        <tbody>{deliveries.items.map(row => <tr key={row.deliveryId}>
          <td><code>{row.eventType}</code></td>
          <td><CopyId value={row.deliveryId} /></td>
          <td><StatusBadge status={row.status} /></td>
          <td>{row.attemptCount}<span> {row.attemptCount === 1 ? 'attempt' : 'attempts'}</span></td>
          <td><time dateTime={row.createdAt}>{recentDate.format(new Date(row.createdAt))}</time></td>
          <td><Link className="event-details-link" to={deliveryPath(projectId, row.deliveryId)}
            state={{ deliveriesSearch: 'endpointId=' + endpoint.endpointId }}
            aria-label={'Details for ' + row.eventType + ' delivery ' + row.deliveryId.slice(0, 8)}>
            <span>Details</span><ArrowUpRight /><ChevronRight />
          </Link></td>
        </tr>)}</tbody>
      </table>}
  </section>
}

type HistoryProps = Props & { query: DeliveryQuery; invalid: boolean; change: (params: URLSearchParams) => void }

export function EndpointDeliveries({ endpoint, query, deliveries, busy, reload, invalid, change }: HistoryProps) {
  const { state } = useLocation()
  const section = useRef<HTMLElement>(null)
  const update = (changes: Partial<DeliveryQuery>) => change(endpointDeliveryParams(query, changes))
  const filters = { query, endpoints: [endpoint], busy, update, fixedEndpoint: endpoint.endpointId }
  useLayoutEffect(() => {
    if (window.scrollY > 0) {
      section.current?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [query.page, query.pageSize])
  return <section className="activity-panel endpoint-history" aria-label="Endpoint deliveries" ref={section} tabIndex={-1}>
    <nav className="delivery-statuses" aria-label="Filter by delivery status">
      <Link to={{ search: endpointDeliveryParams(query, { status: '' }).toString() }} state={state}
        aria-current={!query.status ? 'page' : undefined}>All</Link>
      {statuses.map(status => <Link key={status} state={state}
        to={{ search: endpointDeliveryParams(query, { status }).toString() }}
        aria-current={query.status === status ? 'page' : undefined}>
        <StatusBadge status={status} compact />
      </Link>)}
    </nav>
    <DeliveryFilters {...filters} />
    <DeliveryResults {...filters} deliveries={deliveries} invalid={invalid} reload={reload} />
  </section>
}
