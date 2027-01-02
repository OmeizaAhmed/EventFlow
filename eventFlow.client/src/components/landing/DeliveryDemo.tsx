import { useState } from 'react'
import { Boxes, Braces, ChevronRight, Mail, Package } from 'lucide-react'
import { StatusBadge } from '../Feedback'
import { DeliveryInspector } from './DeliveryInspector'
import { FlowCables, MobileCables, OuterCables } from './FlowArtwork'
import { sampleDeliveries } from './sampleDeliveries'
import './delivery-demo.css'

const icons = { Inventory: Boxes, Fulfillment: Package, Notifications: Mail }
const inventory = sampleDeliveries.findIndex(delivery => delivery.status === 'DeadLetter')

export function DeliveryDemo() {
  const [selected, select] = useState(inventory)
  const [expanded, expand] = useState(false)
  const [replayed, setReplayed] = useState(false)

  function replay(active: boolean) {
    select(inventory)
    expand(active)
    setReplayed(active)
  }

  return <section className="landing-demo" aria-label="Sample webhook deliveries">
    <div className="flow-board">
      <div className="landing-wrap flow-layout">
        <OuterCables side="in" />
        <div className="flow-source">
          <span className="flow-icon"><Braces aria-hidden="true" /></span>
          <div>Sample event<code>order.created</code></div>
        </div>
        <FlowCables replayed={replayed} />
        <div className="flow-endpoints" role="group" aria-label="Inspect a destination">
          {sampleDeliveries.map(({ endpoint, status, attempts }, index) => {
            const Icon = icons[endpoint]
            const latest = attempts[attempts.length - 1]
            return <button type="button" key={endpoint} aria-pressed={index === selected}
              aria-controls="sample-attempts" onClick={() => { select(index); expand(true) }}>
              <span className="flow-icon"><Icon aria-hidden="true" /></span>
              <span className="flow-name">{endpoint}
                <code>HTTP {latest.status}<span> · {latest.duration} ms</span></code>
              </span>
              <StatusBadge status={status} />
              <ChevronRight aria-hidden="true" />
            </button>
          })}
          <MobileCables replayed={replayed} />
        </div>
        <OuterCables side="out" />
      </div>
    </div>
    <DeliveryInspector selected={selected} expanded={expanded} onExpandedChange={expand}
      replayed={replayed} onReplay={() => replay(true)} onReset={() => replay(false)} />
  </section>
}
