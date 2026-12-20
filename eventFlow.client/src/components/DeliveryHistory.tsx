import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, Clock3, Webhook } from 'lucide-react'
import { destination, projectBase } from '../api/overview'
import type { Delivery, Endpoint } from '../api/overview'
import { CopyId, Received } from './Activity'
import { DataTable } from './DataTable'
import { EmptyState, StatusBadge } from './Feedback'

type Props = { projectId: string; rows: Delivery[]; endpoints: Endpoint[] }

export function DeliveryHistory({ projectId, rows, endpoints }: Props) {
  const base = projectBase(projectId)
  const { search } = useLocation()
  return <div className="delivery-table">
    <DataTable label="Delivery history" rows={rows} rowKey={row => row.deliveryId}
      empty={<EmptyState title="No deliveries recorded" />}
      columns={[
        { key: 'event', heading: 'Event / Delivery ID', cell: row => <>
          <Link className="delivery-event" to={base + '/events/' + row.eventId}><code>{row.eventType}</code></Link>
          <CopyId value={row.deliveryId} />
        </> },
        { key: 'destination', heading: 'Destination', cell: row =>
          <div className="delivery-destination"><Webhook /><span>{destination(row, endpoints)}</span></div> },
        { key: 'status', heading: 'Status', cell: row => <StatusBadge status={row.status} /> },
        { key: 'attempts', heading: 'Attempts', cell: row => row.attemptCount },
        { key: 'retry', heading: 'Next retry', cell: row => row.nextRetryAt ?
          <div className="delivery-retry"><Clock3 /><Received value={row.nextRetryAt} /></div> : <span className="muted">—</span> },
        { key: 'created', heading: 'Created', cell: row => <Received value={row.createdAt} /> },
        { key: 'inspect', heading: 'Delivery details', hideHeading: true, cell: row =>
          <Link className="event-details-link" to={base + '/deliveries/' + row.deliveryId}
            state={{ deliveriesSearch: search }} aria-label={'Inspect ' + destination(row, endpoints) + ' delivery ' + row.deliveryId.slice(0, 8)}>
            Inspect <ArrowUpRight />
          </Link> },
      ]} />
  </div>
}
