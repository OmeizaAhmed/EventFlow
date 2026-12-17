import { Link, useLoaderData, useParams } from 'react-router-dom'
import { monitoringLoader } from '../overview-loaders'
import { CopyId, DeliveryTable, EventsTable, Pager } from '../components/Activity'
import { StatusBadge } from '../components/Feedback'
import { projectBase } from '../api/overview'

function Payload({ value }: { value: string }) {
  return (
    <details className="panel">
      <summary>Event payload</summary>
      <pre>{value}</pre>
    </details>
  )
}

export default function Monitoring() {
  const data = useLoaderData<typeof monitoringLoader>()
  const id = useParams().projectId!
  const base = projectBase(id)
  if (data.kind === 'events')
    return (
      <>
        <EventsTable projectId={id} endpoints={[]} rows={data.events.items} />
        <Pager data={data.events} />
      </>
    )
  if (data.kind === 'deliveries')
    return (
      <>
        <DeliveryTable projectId={id} endpoints={data.endpoints ?? []} rows={data.deliveries.items} />
        <Pager data={data.deliveries} />
      </>
    )
  if (data.kind === 'event')
    return (
      <div className="overview">
        <section className="panel">
          <h2>
            <code>{data.event.eventType}</code>
          </h2>
          <CopyId value={data.event.eventId} /> · {new Date(data.event.createdAt).toLocaleString()}
        </section>
        <Payload value={data.event.payload} />
        <h2>Destinations</h2>
        <DeliveryTable projectId={id} endpoints={data.endpoints ?? []} rows={data.deliveries.items} />
        <Pager data={data.deliveries} />
      </div>
    )
  const { delivery, endpointUrl, payload } = data.detail
  return (
    <div className="overview">
      <section className="panel">
        <h2>{endpointUrl}</h2>
        <StatusBadge status={delivery.status} />
        <dl className="details">
          <dt>Delivery ID</dt>
          <dd>
            <CopyId value={delivery.deliveryId} />
          </dd>
          <dt>Event</dt>
          <dd>
            <Link to={base + '/events/' + delivery.eventId}>
              <code>{delivery.eventType}</code>
            </Link>
          </dd>
          {delivery.nextRetryAt && (
            <>
              <dt>Next retry</dt>
              <dd>{new Date(delivery.nextRetryAt).toLocaleString()}</dd>
            </>
          )}
          {delivery.replayOfDeliveryId && (
            <>
              <dt>Original delivery</dt>
              <dd>
                <Link to={base + '/deliveries/' + delivery.replayOfDeliveryId}>
                  {delivery.replayOfDeliveryId}
                </Link>
              </dd>
            </>
          )}
        </dl>
      </section>
      <Payload value={payload} />
      <section className="panel">
        <h2>Attempt history</h2>
        {data.attempts.items.length === 0 && <p>No attempts recorded.</p>}
        {data.attempts.items.map((a) => (
          <details key={a.deliveryAttemptId}>
            <summary>
              Attempt {a.attemptNumber} · {a.httpStatusCode ?? 'No HTTP response'} · {a.durationMilliseconds}{' '}
              ms
            </summary>
            <p>{a.errorMessage}</p>
            <pre>{a.responseBody ?? 'No response body recorded.'}</pre>
          </details>
        ))}
        <Pager data={data.attempts} />
      </section>
    </div>
  )
}
