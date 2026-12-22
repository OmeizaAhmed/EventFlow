import { useLayoutEffect, useRef, useState } from 'react'
import {
  Link, Navigate, useLoaderData, useLocation, useNavigate, useNavigation, useOutletContext,
  useRevalidator, useSearchParams,
} from 'react-router-dom'
import { Pencil, Power, RefreshCw, Trash2, Webhook } from 'lucide-react'
import type { Project } from '../api/client'
import { endpointName, projectBase } from '../api/overview'
import type { Endpoint } from '../api/overview'
import { CopyButton } from '../components/Activity'
import { Button } from '../components/Controls'
import { EndpointActionDialog } from '../components/EndpointActions'
import type { EndpointAction } from '../components/EndpointActions'
import { SubscriptionHistory, SubscriptionPreview } from '../components/EndpointSubscriptions'
import { EndpointDeliveries, RecentDeliveries } from '../components/EndpointDeliveries'
import { StatusBadge } from '../components/Feedback'
import { visibleTabs } from '../endpoint-details'
import type { endpointDetailsLoader } from '../overview-loaders'
import { canManageSetup } from '../overview-model'
import '../events.css'
import '../endpoints.css'
import '../endpoint-details.css'

function EndpointMetadata({ endpoint }: { endpoint: Endpoint }) {
  return <section className="endpoint-metadata">
    <h2>Endpoint details</h2>
    <dl>
      <dt>URL</dt>
      <dd><code>{endpoint.url}</code>
        <CopyButton value={endpoint.url} label="Copy endpoint URL" success="Endpoint URL copied" />
      </dd>
      <dt>Endpoint ID</dt>
      <dd><code>{endpoint.endpointId}</code>
        <CopyButton value={endpoint.endpointId} label="Copy endpoint ID" success="Endpoint ID copied" />
      </dd>
      <dt>Created</dt>
      <dd><time dateTime={endpoint.createdAt}>{new Date(endpoint.createdAt).toLocaleString('en-US', {
        dateStyle: 'medium', timeStyle: 'short',
      })}</time></dd>
    </dl>
  </section>
}

function EndpointSettings({ endpoint, select }: { endpoint: Endpoint; select: (action: EndpointAction) => void }) {
  const action = endpoint.isActive ? 'Deactivate' : 'Activate'
  return <section className="activity-panel endpoint-settings">
    <div>
      <div><h2>Destination</h2><p>{endpoint.description}</p><code>{endpoint.url}</code></div>
      <Button variant="primary" onClick={() => select('Edit')}><Pencil />Edit destination</Button>
    </div>
    <div>
      <div><h2>Delivery status</h2><p>{endpoint.isActive
        ? 'Deactivating stops new deliveries and keeps the current subscriptions.'
        : 'Activate this endpoint to receive matching events.'}</p></div>
      <Button onClick={() => select(action)}><Power />{action} endpoint</Button>
    </div>
    <div>
      <div><h2>Delete endpoint</h2><p>Only endpoints without delivery history can be deleted.
        Deletion also removes all subscriptions.</p></div>
      <Button variant="danger" onClick={() => select('Delete')}><Trash2 />Delete endpoint</Button>
    </div>
  </section>
}

export default function EndpointDetails() {
  const project = useOutletContext<Project>()
  const { endpoint, tab, deliveries, query, invalid } = useLoaderData<typeof endpointDetailsLoader>()
  const { projectId } = project
  const manage = canManageSetup(project.role)
  const tabs = visibleTabs(manage)
  const { state } = useLocation()
  const navigate = useNavigate()
  const [, setParams] = useSearchParams()
  const [action, setAction] = useState<EndpointAction | null>(null)
  const navigation = useNavigation()
  const refresh = useRevalidator()
  const busy = navigation.state !== 'idle' || refresh.state !== 'idle'
  const reload = () => void refresh.revalidate()
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [endpoint.endpointId])
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [endpoint.endpointId, tab])
  if (!tabs.includes(tab)) return <Navigate to={{ search: '' }} replace state={state} />

  return <div className="events-page endpoints-page endpoint-details" aria-busy={busy}>
    <header className="overview-heading">
      <div className="project-caption">
        <Webhook /><h1 ref={heading} tabIndex={-1}>{endpointName(endpoint)}</h1>
        <StatusBadge status={endpoint.isActive ? 'Active' : 'Inactive'} />
      </div>
      <div className="overview-actions">
        <Button className="endpoint-refresh" aria-label="Refresh" aria-disabled={busy} onClick={busy ? undefined : reload}>
          <RefreshCw className={busy ? 'spin' : undefined} /><span>Refresh</span>
        </Button>
        {manage && tab === 'Overview' && <Button variant="primary" disabled={busy} aria-haspopup="dialog" aria-label="Edit endpoint"
          onClick={() => setAction('Edit')}><Pencil /><span>Edit<span> endpoint</span></span></Button>}
      </div>
    </header>
    {busy && <span role="status" className="sr-only">Updating endpoint…</span>}
    <nav className="endpoint-nav" aria-label="Endpoint sections">
      {tabs.map(name => <Link key={name} aria-current={tab === name ? 'page' : undefined}
        to={{ search: name === 'Overview' ? '' : '?tab=' + name.toLowerCase() }} state={state}>{name}</Link>)}
    </nav>
    {tab === 'Overview' && <>
      <div className="activity-panel endpoint-overview">
        <EndpointMetadata endpoint={endpoint} />
        {manage && <SubscriptionPreview projectId={projectId} endpoint={endpoint} />}
      </div>
      <RecentDeliveries projectId={projectId} endpoint={endpoint} deliveries={deliveries} reload={reload} busy={busy} />
    </>}
    {tab === 'Subscriptions' && <SubscriptionHistory key={endpoint.endpointId} projectId={projectId} endpoint={endpoint} />}
    {tab === 'Deliveries' && <EndpointDeliveries endpoint={endpoint} deliveries={deliveries} query={query}
      invalid={invalid} reload={reload} busy={busy} change={params => setParams(params, { state })} />}
    {tab === 'Settings' && <EndpointSettings endpoint={endpoint} select={setAction} />}
    {manage && action && <EndpointActionDialog key={action} projectId={projectId} endpoint={endpoint}
      action={action} close={() => setAction(null)} deactivate={() => setAction('Deactivate')}
      refresh={completed => {
        if (completed === 'Delete') void navigate({ pathname: projectBase(projectId) + '/endpoints',
          search: state?.endpointsSearch }, { replace: true })
        else reload()
      }} />}
  </div>
}
