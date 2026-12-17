import { useState } from 'react'
import { Link, useFetcher, useOutlet, useLoaderData, useLocation, useNavigation, useRouteLoaderData } from 'react-router-dom'
import { Plus } from 'lucide-react'
import type { overviewLoader } from '../overview-loaders'
import { workspaceLoader } from '../routes'
import { ApiError } from '../api/client'
import { Sidebar } from '../components/Sidebar'
import { DashboardHeader } from '../components/DashboardHeader'
import { destinations } from '../components/navigation'
import { Drawer, Modal } from '../components/Overlay'
import { EmptyState, StatusBadge } from '../components/Feedback'
import { DataTable } from '../components/DataTable'
import { SignOut } from '../components/SignOut'
import { Button, Field } from '../components/Controls'

function CreateProjectDialog({ close }: { close: () => void }) {
  const fetcher = useFetcher<string>()
  const busy = fetcher.state !== 'idle'
  return <Modal title="Create project" onClose={() => { if (!busy) close() }}>
    <fetcher.Form method="post" action="/projects" className="form-stack">
      <Field name="name" label="Project name" required maxLength={200} readOnly={busy} />
      {fetcher.data && <p className="error-text" role="alert">{fetcher.data}</p>}
      <div className="actions">
        <Button disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" busy={busy}>Create project</Button>
      </div>
    </fetcher.Form>
  </Modal>
}

export default function Workspace() {
  const { user, projects, project } = useLoaderData<typeof workspaceLoader>()
  const location = useLocation()
  const navigation = useNavigation()
  const [panel, setPanel] = useState<'menu' | 'profile' | 'projects' | 'create' | null>(null)
  const outlet = useOutlet(project)
  const overview = useRouteLoaderData<typeof overviewLoader>('overview')
  const suffix = project ? location.pathname.split('/')[3] : ''
  const path = suffix ? '/' + suffix : ''
  const deadLetters = path === '/deliveries' && new URLSearchParams(location.search).get('status') === 'DeadLetter'
  const section = destinations.find(item => item.path === (deadLetters ? path + '?status=DeadLetter' : path))
  if (project && !section) throw new ApiError(404, 'Page unavailable')
  if (project && section?.path === '/api-keys' && !['Owner', 'Admin'].includes(project.role ?? '')) throw new ApiError(403, 'Access restricted')
  const active = project ? section!.name : 'Projects'
  const detail = !!location.pathname.split('/')[4]
  const title = detail && active === 'Events' ? 'Event details' : detail && active === 'Deliveries' ? 'Delivery details' : active === 'Overview' ? 'Project overview' : active
  const close = () => setPanel(null)
  const sidebar = <Sidebar project={project} active={active} close={close} switchProject={() => setPanel('projects')}
    deadLetters={overview?.groups.find(group => group.status === 'DeadLetter')?.result?.totalCount} />
  return <div className="shell"><a className="skip" href="#workspace">Skip to content</a>
    <aside>{sidebar}</aside>
    <div className="workspace"><DashboardHeader user={user} project={project} title={title}
      openMenu={() => setPanel('menu')} openProfile={() => setPanel('profile')} />
      <main id="workspace" tabIndex={-1} aria-busy={navigation.state !== 'idle'}>
        {!project ? <div className="actions mb-6 flex-wrap">
          <h1 className="mb-0!">{title}</h1>
          <Button variant="primary" onClick={() => setPanel('create')}><Plus />Create project</Button>
        </div> : active !== 'Overview' && <h1>{title}</h1>}
        {!project ? <DataTable label="Accessible projects" rows={projects} rowKey={p => p.projectId}
          columns={[
            { key: 'name', heading: 'Project', cell: p => <Link to={'/projects/' + p.projectId}>{p.name}</Link> },
            { key: 'role', heading: 'Your role', cell: p => p.role ?? '—' },
            { key: 'status', heading: 'Status', cell: p => <StatusBadge status={p.isActive ? 'Active' : 'Inactive'} /> },
            { key: 'created', heading: 'Created', cell: p => new Date(p.createdAt).toLocaleDateString() },
          ]} empty={<EmptyState title="No projects yet"><p>Create a project or accept an invitation to get started.</p></EmptyState>} />
          : ['', '/events', '/deliveries'].includes(path) ? <div key={project.projectId}>{outlet}</div>
          : <EmptyState title="View in development"><p>The {active.toLowerCase()} view is planned for a later phase.</p>
              <Link to={'/projects/' + project.projectId}>Back to overview</Link></EmptyState>}
      </main></div>
    {!project && panel === 'create' && <CreateProjectDialog close={close} />}
    {panel === 'menu' && <Drawer title="Navigation" onClose={close}>{sidebar}</Drawer>}
    {panel === 'projects' && <Modal title="Switch project" onClose={close}>
      <div className="project-list">{projects.map(p => <Link to={'/projects/' + p.projectId} onClick={close} key={p.projectId}>
        {p.name}<span>{p.role}</span></Link>)}</div><Link to="/projects" onClick={close}>View all projects</Link>
    </Modal>}
    {panel === 'profile' && <Drawer title="Profile" onClose={close}>
      <h2>{user.firstName} {user.lastName}</h2><p>{user.email}</p>
      {user.roles.length > 0 && <p>{user.roles.join(', ')}</p>}<SignOut /><Button onClick={close}>Done</Button>
    </Drawer>}
  </div>
}
