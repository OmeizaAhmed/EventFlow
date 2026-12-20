import { useLayoutEffect, useRef } from 'react'
import { Link, useLoaderData, useLocation, useNavigation, useRevalidator } from 'react-router-dom'
import { Activity, ArrowUpRight, Clock3, RefreshCw, Webhook } from 'lucide-react'
import { destination, projectBase } from '../api/overview'
import type { Delivery, Endpoint } from '../api/overview'
import type { eventDetailsLoader } from '../overview-loaders'
import { CopyId, Pager, Received } from '../components/Activity'
import { Button } from '../components/Controls'
import { StatusBadge } from '../components/Feedback'
import { EventPayload } from '../components/EventPayload'
import '../event-details.css'

const receivedAt = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
  second: '2-digit', hourCycle: 'h23', timeZone: 'UTC', timeZoneName: 'short',
})

type TableProps = { projectId: string; rows: Delivery[]; endpoints: Endpoint[] }

function Destinations({ projectId, rows, endpoints }: TableProps) {
  const base = projectBase(projectId) + '/deliveries/'
  return <table className="event-destinations">
    <caption className="sr-only">Deliveries for this event</caption>
    <thead><tr>
      <th scope="col">Destination</th>
      <th scope="col">Delivery ID</th>
      <th scope="col">Status</th>
      <th scope="col">Attempts</th>
      <th scope="col">Next retry</th>
      <th scope="col"><span className="sr-only">Delivery details</span></th>
    </tr></thead>
    <tbody>{rows.map(row => {
      const name = destination(row, endpoints)
      return <tr key={row.deliveryId}>
        <td className="target-name">
          <div><Webhook /><span>{name}</span></div>
          {row.replayOfDeliveryId && <small>Replay of{' '}
            <Link to={base + row.replayOfDeliveryId}>{row.replayOfDeliveryId.slice(0, 8)}</Link>
          </small>}
        </td>
        <td className="target-id"><CopyId value={row.deliveryId} /></td>
        <td className="target-status"><StatusBadge status={row.status} /></td>
        <td className="target-attempts">
          {row.attemptCount}<span>{row.attemptCount === 1 ? ' attempt' : ' attempts'}</span>
        </td>
        <td className="target-retry">
          {row.nextRetryAt ? <div>
            <Clock3 /><span>Next retry </span><Received value={row.nextRetryAt} />
          </div> : <span>—</span>}
        </td>
        <td className="target-inspect">
          <Link to={base + row.deliveryId} aria-label={'Inspect ' + name + ' delivery ' + row.deliveryId.slice(0, 8)}>
            Inspect <ArrowUpRight />
          </Link>
        </td>
      </tr>
    })}</tbody>
  </table>
}

export default function EventDetails() {
  const { event, deliveries, endpoints } = useLoaderData<typeof eventDetailsLoader>()
  const { state } = useLocation()
  const refresh = useRevalidator()
  const navigation = useNavigation()
  const busy = refresh.state !== 'idle' || navigation.state !== 'idle'
  const reload = () => void refresh.revalidate()
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [event.eventId])

  return <div className="event-details" aria-busy={busy}>
    <header className="event-details-heading">
      <h1 tabIndex={-1} ref={heading}>Event details</h1>
      <div className="event-name"><Activity /><code>{event.eventType}</code></div>
      <Button disabled={busy} onClick={reload}>
        <RefreshCw className={busy ? 'spin' : undefined} />Refresh
      </Button>
    </header>
    {busy && <span role="status" className="sr-only">Updating event details…</span>}
    <dl className="panel event-metadata" aria-label="Event information">
      <div><dt>Event ID</dt><dd><CopyId value={event.eventId} /></dd></div>
      <div><dt>Project ID</dt><dd><CopyId value={event.projectId} /></dd></div>
      <div><dt>Received</dt><dd>
        <time dateTime={event.createdAt}>{receivedAt.format(new Date(event.createdAt))}</time>
      </dd></div>
    </dl>
    <section className="activity-panel destination-panel" aria-labelledby="destination-heading">
      <header>
        <h2 id="destination-heading">Destinations</h2>
        <span className="event-count">{(deliveries?.totalCount ?? event.deliveryCount).toLocaleString()}</span>
      </header>
      {!deliveries ? <p role="alert" className="read-error">
        Destinations are unavailable. <Button disabled={busy} onClick={reload}>Try again</Button>
      </p> : <>
        {!endpoints && deliveries.items.length > 0 && <p role="status" className="read-error">
          Endpoint names are unavailable. Showing IDs. <Button disabled={busy} onClick={reload}>Try again</Button>
        </p>}
        {deliveries.items.length ? (
          <Destinations projectId={event.projectId} endpoints={endpoints ?? []} rows={deliveries.items} />
        ) : deliveries.page > 1 ? (
          <p>No destinations on this page. <Link to="?page=1" state={state}>Go to first page</Link></p>
        ) : <p>No deliveries recorded for this event.</p>}
        {deliveries.items.length > 0 && <Pager data={deliveries} />}
      </>}
    </section>
    <EventPayload key={event.eventId} value={event.payload} />
  </div>
}
