import { useState } from 'react'
import { Link, useLoaderData, useOutletContext, useRevalidator } from 'react-router-dom'
import {
  Activity,
  ArrowUpRight,
  CheckCheck,
  CircleAlert,
  KeyRound,
  Plus,
  RefreshCw,
  Send,
  Users,
  BookOpen,
} from 'lucide-react'
import { overviewLoader } from '../overview-loaders'
import type { Project } from '../api/client'
import { projectBase } from '../api/overview'
import { EventsTable, DeliveryTable, CopyId } from '../components/Activity'
import { StatusBadge } from '../components/Feedback'
import { Button } from '../components/Controls'
import { OverviewAction } from '../components/OverviewAction'
import type { Action } from '../components/OverviewAction'
import '../overview.css'

const number = new Intl.NumberFormat()
const count = (n: number | undefined) => (n === undefined ? '—' : number.format(n))

export default function ProjectOverview() {
  const project = useOutletContext<Project>()
  const { events, deliveries, groups, endpoints } = useLoaderData<typeof overviewLoader>()
  const refresh = useRevalidator()
  const [action, setAction] = useState<Action | null>(null)
  const manage = project.role === 'Owner' || project.role === 'Admin'
  const base = projectBase(project.projectId)
  const total = deliveries?.totalCount
  const complete = groups.every((g) => g.result !== null)
  const reconciled =
    complete && total && total === groups.reduce((n, g) => n + (g.result?.totalCount ?? 0), 0)
  const metrics = [
    { label: 'Total events', value: events?.totalCount, icon: Activity, to: '/events' },
    { label: 'Total deliveries', value: total, icon: Send, to: '/deliveries' },
    ...(['Delivered', 'DeadLetter'] as const).map((status) => ({
      label: status === 'Delivered' ? 'Delivered' : 'Dead letters',
      value: groups.find((g) => g.status === status)?.result?.totalCount,
      icon: status === 'Delivered' ? CheckCheck : CircleAlert,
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
    <div className="overview">
      <div className="overview-heading">
        <div>
          <h1>Project overview</h1>
          <p className="project-caption">
            {project.name} <StatusBadge status={project.isActive ? 'Active' : 'Inactive'} />
          </p>
        </div>
        <div className="overview-actions">
          <Button aria-label="Refresh overview" busy={refresh.state !== 'idle'} onClick={reload}>
            <RefreshCw />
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
            <span>
              <m.icon />
              {m.label}
            </span>
            <strong>{count(m.value)}</strong>
          </Link>
        ))}
      </div>
      <section className="panel status-panel">
        <header>
          <h2>Delivery status</h2>
          <Link to={base + '/deliveries'}>
            View deliveries <ArrowUpRight />
          </Link>
        </header>
        {!!reconciled && (
          <div className="status-bar" aria-hidden="true">
            {groups.map((g) => (
              <i
                key={g.status}
                style={{ flexGrow: g.result!.totalCount, backgroundColor: 'var(--' + g.status + '-text)' }}
              />
            ))}
          </div>
        )}
        <ul className="status-legend">
          {groups.map((g) => (
            <li key={g.status}>
              <Link to={base + '/deliveries?status=' + g.status}>
                <StatusBadge status={g.status} /> <b>{count(g.result?.totalCount)}</b>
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
          <EventsTable projectId={project.projectId} endpoints={endpoints ?? []} rows={events.items} />
        ) : (
          <p>Recent events unavailable.</p>
        )}
      </section>
      {events?.totalCount === 0 && (
        <section className="panel">
          <h2>Set up your first delivery</h2>
          <ol className="setup-list">
            <li>{manage ? 'Generate a live project API key.' : 'Ask a project manager for a live key.'}</li>
            <li>
              {manage
                ? 'Add an endpoint and save its signing secret.'
                : 'Ask a project manager to register the endpoint.'}
            </li>
            <li>
              {manage
                ? 'Subscribe the endpoint to an event type.'
                : 'Ask a project manager to subscribe the endpoint.'}
            </li>
            <li>Publish an event with the matching type.</li>
            <li>Open its destination and verify delivery.</li>
          </ol>
        </section>
      )}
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
          {deliveries ? (
            <DeliveryTable
              projectId={project.projectId}
              endpoints={endpoints ?? []}
              rows={deliveries.items}
            />
          ) : (
            <p>Recent deliveries unavailable.</p>
          )}
        </section>
      </div>
      <section className="panel">
        <header>
          <h2>Project information</h2>
        </header>
        <dl className="details">
          <dt>Project ID</dt>
          <dd>
            <CopyId value={project.projectId} />
          </dd>
          <dt>Your role</dt>
          <dd>{project.role ?? '—'}</dd>
          <dt>Active endpoints</dt>
          <dd>{count(endpoints?.filter((e) => e.isActive).length)}</dd>
        </dl>
        <div className="overview-actions">
          {manage && (
            <>
              <Button onClick={() => setAction('Generate API key')}>
                <KeyRound />
                Generate API key
              </Button>
              <Button onClick={() => setAction('Invite member')}>
                <Users />
                Invite member
              </Button>
            </>
          )}
          <a href="https://github.com/OmeizaAhmed/EventFlow/blob/HEAD/README.md">
            <BookOpen />
            Integration guide
          </a>
        </div>
      </section>
      {action && (
        <OverviewAction project={project} action={action} onClose={() => setAction(null)} refresh={reload} />
      )}
    </div>
  )
}
