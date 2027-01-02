import { useEffect, useRef } from 'react'
import { Clock3, ListTree, RotateCcw } from 'lucide-react'
import { Button } from '../Controls'
import { StatusBadge } from '../Feedback'
import { sampleDeliveries } from './sampleDeliveries'
import './delivery-inspector.css'

type InspectorProps = {
  selected: number
  expanded: boolean
  onExpandedChange: (open: boolean) => void
  replayed: boolean
  onReplay: () => void
  onReset: () => void
}

export function DeliveryInspector({
  selected, expanded, onExpandedChange, replayed, onReplay, onReset,
}: InspectorProps) {
  const inspector = useRef<HTMLElement>(null)
  const delivery = sampleDeliveries[selected]
  const { endpoint, attempts, status } = delivery
  const latest = attempts[attempts.length - 1]
  const failed = status === 'DeadLetter'
  const hasReplay = failed && replayed

  useEffect(() => {
    if (expanded) inspector.current?.scrollIntoView({ block: 'nearest' })
  }, [expanded, replayed, selected])

  return <section className="sample-inspector" aria-label="Sample delivery inspector" ref={inspector}>
    <div className="landing-wrap sample-summary">
      <div aria-live="polite" aria-atomic="true">
        <h2>{endpoint} returned HTTP {latest.status} on attempt {latest.number}.</h2>
        {hasReplay
          ? <p><span className="sr-only">Replay queued for Inventory. </span>You can still inspect the original delivery and its attempts.</p>
          : <p>{failed ? 'Replay just the Inventory webhook.' : 'This endpoint received the order.'} This example sends no real requests.</p>}
      </div>
      <div className="sample-actions">
        <Button className="landing-button" aria-controls="sample-attempts"
          aria-expanded={expanded} onClick={() => onExpandedChange(!expanded)}>
          <ListTree aria-hidden="true" />{expanded ? 'Hide attempts' : 'View attempts'}
        </Button>
        {failed && <Button className="landing-button" variant="primary" onClick={replayed ? onReset : onReplay}>
          <RotateCcw aria-hidden="true" />{replayed ? 'Reset example' : 'Replay delivery'}
        </Button>}
      </div>
    </div>
    <div id="sample-attempts" className="sample-attempts" hidden={!expanded}>
      <div className="landing-wrap sample-details">
        {hasReplay && <div className="sample-replay">
          <Clock3 aria-hidden="true" />
          <p><strong>Replay queued for Inventory.</strong> The other endpoints received no new deliveries.</p>
          <code>DLV-ORD-123-04</code>
        </div>}
        <div>
          <div className="sample-endpoint">
            <h3>{endpoint}</h3>
            <StatusBadge status={status} />
          </div>
          <code className="muted">{delivery.url}</code>
          <dl>
            <dt>{hasReplay ? 'Original delivery' : 'Delivery ID'}</dt>
            <dd><code>{delivery.id}</code></dd>
          </dl>
        </div>
        <div>
          <h3 id="sample-history-title">{failed ? 'Last three attempts' : 'Attempt history'}</h3>
          <div className="table-scroll">
            <table aria-labelledby="sample-history-title">
              <thead><tr>
                <th scope="col">Attempt</th>
                <th scope="col">HTTP response</th>
                <th scope="col">Duration</th>
              </tr></thead>
              <tbody>{attempts.map(attempt => <tr key={attempt.number}>
                <th scope="row"><code>#{attempt.number}</code></th>
                <td><code className={attempt.status >= 400 ? 'error-text' : 'sample-success'}>{attempt.status}</code> {attempt.response}</td>
                <td><code>{attempt.duration} ms</code></td>
              </tr>)}</tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  </section>
}
