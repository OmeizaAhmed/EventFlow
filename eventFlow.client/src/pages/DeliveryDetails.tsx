import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLoaderData, useLocation, useNavigation, useOutletContext, useRevalidator } from 'react-router-dom'
import { Activity, ArrowRight, Clock3, RefreshCw, Webhook } from 'lucide-react'
import type { Project } from '../api/client'
import { deliveryPath, endpointName, projectBase } from '../api/overview'
import type { DeliveryDetail, Endpoint } from '../api/overview'
import { CopyButton, CopyId, Timestamp } from '../components/Activity'
import { AttemptHistory } from '../components/AttemptHistory'
import { Button } from '../components/Controls'
import { EventPayload } from '../components/EventPayload'
import { StatusBadge } from '../components/Feedback'
import { ReplayDelivery } from '../components/ReplayDelivery'
import { replayAccess, retryCountdown, timestamp } from '../delivery-details'
import type { deliveryDetailsLoader } from '../overview-loaders'
import '../event-details.css'
import '../delivery-details.css'

type SummaryProps = { projectId: string; detail: DeliveryDetail; endpoint: Endpoint | null }

function RetryCountdown({ value }: { value: string }) {
  const [now, setNow] = useState(Date.now)
  const remaining = Date.parse(value) - now
  const due = remaining <= 0
  const { state, revalidate } = useRevalidator()
  const navigation = useNavigation()
  const checks = useRef(0)

  useEffect(() => {
    if (!Number.isFinite(remaining) || remaining <= 0) return
    // Recompute from the deadline after sleeping or switching tabs.
    const tick = () => setNow(Date.now())
    const timer = window.setTimeout(tick, remaining % 1000 || 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [remaining])

  useEffect(() => {
    // The worker can still be processing when the countdown expires.
    if (!due || state !== 'idle' || navigation.state !== 'idle' || checks.current >= 3) return
    let timer: number | undefined
    function scheduleCheck() {
      window.clearTimeout(timer)
      if (document.hidden) return
      timer = window.setTimeout(() => {
        checks.current++
        void revalidate()
      }, checks.current === 0 ? 2000 : 5000)
    }
    scheduleCheck()
    document.addEventListener('visibilitychange', scheduleCheck)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', scheduleCheck)
    }
  }, [due, state, navigation.state, revalidate])

  if (!Number.isFinite(remaining)) return <>Unavailable</>
  return <Timestamp value={value}>{retryCountdown(remaining)}</Timestamp>
}

function DeliverySummary({ projectId, detail, endpoint }: SummaryProps) {
  const { delivery, endpointUrl } = detail
  const { state } = useLocation()
  const source = projectBase(projectId) + '/events/' + delivery.eventId
  return <section className="activity-panel delivery-summary" aria-label="Delivery information">
    <div className="delivery-route">
      <Link className="event-name" to={source}><Activity /><code>{delivery.eventType}</code></Link>
      <ArrowRight />
      <span className="delivery-target"><Webhook />{endpoint ? endpointName(endpoint) : delivery.endpointId.slice(0, 8)}</span>
      <div className="delivery-url">
        <code>{endpointUrl}</code>
        <CopyButton value={endpointUrl} label="Copy endpoint URL" success="Endpoint URL copied" />
      </div>
    </div>
    <dl className="delivery-metadata">
      <div><dt>Delivery ID</dt><dd><CopyId value={delivery.deliveryId} /></dd></div>
      <div><dt>Event ID</dt><dd><CopyId value={delivery.eventId} to={source} /></dd></div>
      <div><dt>Created</dt><dd>
        <time dateTime={delivery.createdAt}>{timestamp.format(new Date(delivery.createdAt))}</time>
      </dd></div>
      <div className={delivery.nextRetryAt ? 'scheduled' : undefined}>
        <dt>Next retry</dt>
        <dd>{delivery.nextRetryAt ? <>
          <Clock3 /><RetryCountdown key={delivery.nextRetryAt} value={delivery.nextRetryAt} />
        </> : 'None'}</dd>
      </div>
    </dl>
    {delivery.replayOfDeliveryId && <p>Replay of{' '}
      <Link to={deliveryPath(projectId, delivery.replayOfDeliveryId)} state={state}>
        <code>{delivery.replayOfDeliveryId.slice(0, 8)}</code>
      </Link>
    </p>}
  </section>
}

export default function DeliveryDetails() {
  const { detail, endpoint, attempts } = useLoaderData<typeof deliveryDetailsLoader>()
  const { delivery, payload } = detail
  const project = useOutletContext<Project>()
  const access = replayAccess(project, delivery.status, endpoint)
  const refresh = useRevalidator()
  const navigation = useNavigation()
  const busy = navigation.state !== 'idle' || refresh.state !== 'idle'
  const reload = () => void refresh.revalidate()
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [delivery.deliveryId])

  return <div key={delivery.deliveryId} className="event-details delivery-details" aria-busy={busy}>
    <header className="delivery-heading">
      <h1 ref={heading} tabIndex={-1}>Delivery details</h1>
      <StatusBadge status={delivery.status} />
      <Button className="refresh-delivery" aria-disabled={busy} onClick={busy ? undefined : reload}>
        <RefreshCw className={busy ? 'spin' : undefined} />Refresh
      </Button>
      {access.visible && <ReplayDelivery projectId={project.projectId} detail={detail} reason={access.reason} busy={busy} />}
    </header>
    {busy && <span className="sr-only" role="status">Updating delivery details…</span>}
    {!endpoint && <p className="read-error" role="status">
      Endpoint information is unavailable. <Button onClick={reload} disabled={busy}>Try again</Button>
    </p>}
    <DeliverySummary projectId={project.projectId} detail={detail} endpoint={endpoint} />
    <AttemptHistory attempts={attempts} delivery={delivery} busy={busy} reload={reload} />
    <EventPayload value={payload} defaultOpen={false} />
  </div>
}
