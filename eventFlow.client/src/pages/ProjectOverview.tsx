import { useState } from 'react'
import { Link, useLoaderData, useOutletContext, useRevalidator } from 'react-router-dom'
import {
  Zap,
  ArrowUpRight,
  CircleCheck,
  TriangleAlert,
  Layers,
  KeyRound,
  Plus,
  RefreshCw,
  Send,
} from 'lucide-react'
import { overviewLoader } from '../overview-loaders'
import type { Project } from '../api/client'
import { projectBase } from '../api/overview'
import { EventsTable, DeliveryTable, CopyId } from '../components/Activity'
import { StatusBadge } from '../components/Feedback'
import { Button } from '../components/Controls'
import { OverviewAction } from '../components/OverviewAction'
import type { Action } from '../components/OverviewAction'
import { FirstDelivery, IntegrationGuide } from '../components/FirstDelivery'
import { canManageSetup, consistentTotals, showSetup } from '../overview-model'
import { roleLabel } from '../project-directory'
import '../overview.css'

const number = new Intl.NumberFormat()
const count = (n: number | undefined) => (n === undefined ? '—' : number.format(n))

export default function ProjectOverview() {
  const project = useOutletContext<Project>()
  const { events, deliveries, groups, endpoints } = useLoaderData<typeof overviewLoader>()
  const refresh = useRevalidator()
  const [action, setAction] = useState<Action | null>(null)
  const manage = canManageSetup(project.role)
  const base = projectBase(project.projectId)
  const total = deliveries?.totalCount
  const complete = groups.every((g) => g.result !== null)
  const reconciled = consistentTotals(total, groups.map(g => g.result?.totalCount))
  const empty = events?.totalCount === 0
  const delivered = groups.find(g => g.status === 'Delivered')?.result?.totalCount
  const setup = showSetup(events?.totalCount, delivered)
  const metrics = [
    { label: 'Total events', value: events?.totalCount, icon: Zap, to: '/events' },
    { label: 'Total deliveries', value: total, icon: Layers, to: '/deliveries' },
    ...(['Delivered', 'DeadLetter'] as const).map((status) => ({
      label: status === 'Delivered' ? 'Delivered' : 'Dead letters',
      value: groups.find((g) => g.status === status)?.result?.totalCount,
      icon: status === 'Delivered' ? CircleCheck : TriangleAlert,
      to: '/deliveries?status=' + status,
    })),
  ]
  const attention = groups.filter((g) => g.status === 'Failed' || g.status === 'DeadLetter')
  const queue = attention
    .flatMap((g) => g.result?.items ?? [])
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 5)
  const reload = () => void refresh.revalidate()
  const unavailable = (
    <p className="read-error" role="status">
      Some project data is unavailable. <Button onClick={reload}>Try again</Button>
    </p>
  )
  return (
    <div className="overview project-overview">
      <div className="overview-heading">
        <div className="project-caption">
          <h1>Project overview</h1>
          <StatusBadge status={project.isActive ? 'Active' : 'Inactive'} />
        </div>
        <div className="overview-actions">
          <Button className="refresh-overview" aria-label="Refresh overview" disabled={refresh.state !== 'idle'} onClick={reload}>
            <RefreshCw className={refresh.state !== 'idle' ? 'spin' : undefined} />
          </Button>
          {manage && (
            <Button onClick={() => setAction('Add endpoint')}>
              <Plus />
              Add endpoint
            </Button>
          )}
          <Button variant="primary" disabled={!project.isActive} onClick={() => setAction('Publish event')}>
            <Send />
            Publish event
          </Button>
        </div>
      </div>
      {!project.isActive && <p>Publishing is unavailable while this project is inactive.</p>}
      {(!events || !deliveries || !complete || !endpoints) && unavailable}
      <div className="metric-strip">
        {metrics.map((m) => (
          <Link key={m.label} to={base + m.to}>
            <m.icon />
            <span>{m.label}</span>
            <strong className={m.label === 'Dead letters' && m.value ? 'dead-count' : undefined}>
              {count(m.value)}
            </strong>
          </Link>
        ))}
      </div>
      {!empty && <>
        <section className="panel status-panel">
          <header>
            <h2>Delivery status</h2>
            <Link to={base + '/deliveries'}>
              View deliveries <ArrowUpRight />
            </Link>
          </header>
          {reconciled && (
            <div className="status-bar" aria-hidden="true">
              {groups.map((g) => (
                <i
                  key={g.status}
                  style={{ flexGrow: g.result?.totalCount, backgroundColor: 'var(--' + g.status + '-text)' }}
                />
              ))}
            </div>
          )}
          <ul className="status-legend">
            {groups.map((g) => (
              <li key={g.status}>
                <Link to={base + '/deliveries?status=' + g.status}>
                  <StatusBadge status={g.status} compact /> <b>{count(g.result?.totalCount)}</b>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section className="activity-panel">
          <header>
            <h2>Recent events</h2>
            <Link to={base + '/events'}>
              View all events <ArrowUpRight />
            </Link>
          </header>
          {events ? (
            <EventsTable projectId={project.projectId} endpoints={endpoints ?? []} rows={events.items} expandFirst />
          ) : (
            <p>Recent events unavailable.</p>
          )}
        </section>
      </>}
      {setup && <FirstDelivery project={project} endpoints={endpoints} published={!empty}
        open={setAction} refresh={reload} />}
      {!empty && (
        <div className="delivery-panels">
          <section className="activity-panel">
            <header>
              <h2>Needs attention</h2>
            </header>
            {queue.length ? (
              <DeliveryTable projectId={project.projectId} endpoints={endpoints ?? []} rows={queue} />
            ) : (
              <p>
                {attention.some((g) => !g.result)
                  ? 'Attention queue unavailable.'
                  : 'No failed or dead-letter deliveries.'}
              </p>
            )}
          </section>
          <section className="activity-panel">
            <header>
              <h2>Recent deliveries</h2>
            </header>
            {deliveries?.items.length ? (
              <DeliveryTable
                projectId={project.projectId}
                endpoints={endpoints ?? []}
                rows={deliveries.items}
              />
            ) : (
              <p>{deliveries ? 'No deliveries recorded yet.' : 'Recent deliveries unavailable.'}</p>
            )}
          </section>
        </div>
      )}
      <dl className="panel project-info" aria-label="Project information">
        <div><dt>Project ID</dt><dd><CopyId value={project.projectId} /></dd></div>
        <div><dt>Your role</dt><dd>{roleLabel(project.role)}</dd></div>
        <div><dt>Active endpoints</dt><dd>{count(endpoints?.filter(e => e.isActive).length)}</dd></div>
      </dl>
      {!setup && <div className="overview-actions">
        {manage && <Button onClick={() => setAction('Generate API key')}><KeyRound />Generate API key</Button>}
        <IntegrationGuide projectId={project.projectId} />
      </div>}
      {action && (
        <OverviewAction project={project} action={action} endpoints={endpoints ?? []}
          onClose={() => setAction(null)} refresh={reload} />
      )}
    </div>
  )
}
