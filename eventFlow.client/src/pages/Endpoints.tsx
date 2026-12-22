import { Fragment, useState } from 'react'
import {
  Link, useLoaderData, useNavigation, useOutletContext,
  useRevalidator, useSearchParams,
} from 'react-router-dom'
import {
  ArrowDown, ArrowUp, ArrowUpRight, ChevronDown, ChevronRight, Plus, RefreshCw, Search, Webhook,
} from 'lucide-react'
import type { Project } from '../api/client'
import { endpointName, endpointPath } from '../api/overview'
import type { Endpoint } from '../api/overview'
import { CopyButton, CopyId } from '../components/Activity'
import { Button } from '../components/Controls'
import { EndpointActions } from '../components/EndpointActions'
import { EndpointSubscriptions } from '../components/EndpointSubscriptions'
import { EmptyState, ErrorState, StatusBadge } from '../components/Feedback'
import { OverviewAction } from '../components/OverviewAction'
import { endpointDirectory } from '../endpoint-directory'
import type { endpointsLoader } from '../overview-loaders'
import { canManageSetup } from '../overview-model'
import { statuses } from '../project-directory'
import '../events.css'
import '../endpoints.css'

const createdDate = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric' })

function EndpointUrl({ url }: { url: string }) {
  return <div className="endpoint-url">
    <code title={url}>{url}</code>
    <CopyButton value={url} label={'Copy URL ' + url} success="Endpoint URL copied" />
  </div>
}

type DirectoryProps = { endpoints: Endpoint[]; project: Project; refresh: () => void }

function EndpointDirectory({ project, endpoints, refresh }: DirectoryProps) {
  const { projectId } = project
  const manage = canManageSetup(project.role)
  const [params, setParams] = useSearchParams()
  // Pasted webhook URLs can include sensitive query parameters. Keep search text local.
  const [query, setQuery] = useState('')
  const { status, ascending, counts, rows } = endpointDirectory(endpoints, query, params)
  const [expanded, setExpanded] = useState(() =>
    manage && window.matchMedia('(min-width: 768px)').matches ? rows[0]?.endpointId : undefined)
  function update(key: string, value: string) {
    if ((params.get(key) ?? '') === value) return
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  return <>
    {endpoints.length === 0 ? <EmptyState title="No endpoints yet">
      <p>{manage && project.isActive ? 'Add an HTTPS endpoint to receive webhook events.' :
        'Endpoints will appear here when a project owner or admin adds one.'}</p>
    </EmptyState> : <section className="activity-panel endpoint-directory" aria-label="Endpoint directory">
      <div className="event-toolbar endpoint-toolbar">
        <div role="group" aria-label="Endpoint status" className="endpoint-tabs">
          {statuses.map(tab => <button type="button" key={tab} aria-pressed={status === tab}
            onClick={() => update('status', tab === 'All' ? '' : tab)}>
            {tab !== 'All' && <i aria-hidden="true" data-status={tab} />}
            {tab} <span>{counts[tab].toLocaleString()}</span>
          </button>)}
        </div>
        <div className="event-filter">
          <Search />
          <input type="search" aria-label="Search by name, URL or ID" placeholder="Search by name, URL or ID"
            autoComplete="off" spellCheck={false} value={query} onChange={e => setQuery(e.target.value)} />
          <button type="button" className="icon-button endpoint-sort" onClick={() => update('sort', ascending ? '' : 'oldest')}
            aria-label={ascending ? 'Sort newest first' : 'Sort oldest first'}>
            {ascending ? <ArrowUp /> : <ArrowDown />}
          </button>
        </div>
      </div>
      <p className="sr-only" role="status">{rows.length} endpoints shown</p>
      {!rows.length ? <EmptyState title="No matching endpoints">
        <Button onClick={() => { setQuery(''); update('status', '') }}>Clear filters</Button>
      </EmptyState> : <table className="endpoint-table">
        <caption className="sr-only">Project endpoints</caption>
        <thead><tr>
          <th scope="col">Endpoint</th>
          <th scope="col">Endpoint ID</th>
          <th scope="col">Status</th>
          <th scope="col" aria-sort={ascending ? 'ascending' : 'descending'}>
            <button type="button" onClick={() => update('sort', ascending ? '' : 'oldest')}>
              Created {ascending ? <ArrowUp /> : <ArrowDown />}
            </button>
          </th>
          <th scope="col"><span className="sr-only">Actions</span></th>
        </tr></thead>
        <tbody>{rows.map(endpoint => {
          const id = endpoint.endpointId
          const name = endpointName(endpoint)
          const open = manage && expanded === id
          return <Fragment key={id}>
            <tr className={open ? 'endpoint-row expanded' : 'endpoint-row'}>
              <td><div className="endpoint-identity">
                {manage && <button className="icon-button" type="button" aria-expanded={open}
                  aria-controls={'subscriptions-' + id} aria-label={'Subscriptions for ' + name}
                  onClick={() => setExpanded(open ? undefined : id)}>
                  {open ? <ChevronDown /> : <ChevronRight />}
                </button>}
                <Webhook />
                <strong>{name}</strong>
                <EndpointUrl url={endpoint.url} />
              </div></td>
              <td><CopyId value={id} /></td>
              <td><StatusBadge status={endpoint.isActive ? 'Active' : 'Inactive'} /></td>
              <td><time dateTime={endpoint.createdAt}>{createdDate.format(new Date(endpoint.createdAt))}</time></td>
              <td><div className="endpoint-links">
                <Link className="event-details-link" aria-label={'Details for ' + name}
                  to={endpointPath(projectId, id)} state={{ endpointsSearch: params.toString() }}>
                  Details <ArrowUpRight />
                </Link>
                {manage && <EndpointActions projectId={projectId} endpoint={endpoint} refresh={refresh} />}
              </div></td>
            </tr>
            {manage && <tr id={'subscriptions-' + id} hidden={!open}>
              <td colSpan={5}>
                {open && <EndpointSubscriptions endpoint={endpoint} projectId={projectId} />}
              </td>
            </tr>}
          </Fragment>
        })}</tbody>
      </table>}
    </section>}
  </>
}

export default function Endpoints() {
  const project = useOutletContext<Project>()
  const { endpoints } = useLoaderData<typeof endpointsLoader>()
  const [adding, setAdding] = useState(false)
  const manage = canManageSetup(project.role)
  const refresh = useRevalidator()
  const navigation = useNavigation()
  const pending = refresh.state !== 'idle' || navigation.state !== 'idle'
  const reload = () => void refresh.revalidate()

  return <div className="events-page endpoints-page" aria-busy={pending}>
    <header className="overview-heading">
      <div className="project-caption">
        <h1>Endpoints</h1>
        <span className="event-count">{endpoints?.length.toLocaleString() ?? '—'}</span>
      </div>
      <div className="overview-actions">
        <Button className="endpoint-refresh" aria-label="Refresh" aria-disabled={pending} onClick={pending ? undefined : reload}>
          <RefreshCw className={pending ? 'spin' : undefined} /><span>Refresh</span>
        </Button>
        {manage && <Button variant="primary" disabled={!project.isActive} aria-haspopup="dialog" onClick={() => setAdding(true)}>
          <Plus />Add endpoint
        </Button>}
      </div>
    </header>
    {pending && <span className="sr-only" role="status">Updating endpoints…</span>}
    {manage && !project.isActive && <p>Activate the project before adding an endpoint.</p>}
    {endpoints ? <EndpointDirectory project={project} endpoints={endpoints} refresh={reload} /> :
      <ErrorState title="Could not load endpoints"><Button disabled={pending} onClick={reload}>Try again</Button></ErrorState>}
    {adding && manage && <OverviewAction project={project} action="Add endpoint" refresh={reload} onClose={() => setAdding(false)} />}
  </div>
}
