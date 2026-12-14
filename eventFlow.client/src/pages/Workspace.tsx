import { useState } from 'react'
import { Link, useLoaderData, useLocation, useNavigation } from 'react-router-dom'
import { Copy } from 'lucide-react'
import { workspaceLoader } from '../routes'
import { ApiError } from '../api/client'
import { Sidebar } from '../components/Sidebar'
import { DashboardHeader } from '../components/DashboardHeader'
import { destinations } from '../components/navigation'
import { Drawer, Modal } from '../components/Overlay'
import { EmptyState, StatusBadge } from '../components/Feedback'
import { DataTable } from '../components/DataTable'
import { SignOut } from '../components/SignOut'
import { Button } from '../components/Controls'
import { useToast } from '../components/toast-context'

export default function Workspace() {
  const { user, projects, project } = useLoaderData<typeof workspaceLoader>()
  const location = useLocation()
  const navigation = useNavigation()
  const [panel, setPanel] = useState<'menu' | 'profile' | 'projects' | null>(null)
  const notify = useToast()
  const suffix = project ? location.pathname.split('/').slice(3).join('/') : ''
  const path = suffix ? '/' + suffix : ''
  const deadLetters = path === '/deliveries' && new URLSearchParams(location.search).get('status') === 'DeadLetter'
  const section = destinations.find(item => item.path === (deadLetters ? path + '?status=DeadLetter' : path))
  if (project && !section) throw new ApiError(404, 'Page unavailable')
  if (project && section?.path === '/api-keys' && !['Owner', 'Admin'].includes(project.role ?? '')) throw new ApiError(403, 'Access restricted')
  const active = project ? section!.name : 'Projects'
  const title = active === 'Overview' ? 'Project overview' : active
  const close = () => setPanel(null)
  const sidebar = <Sidebar project={project} active={active} close={close} switchProject={() => setPanel('projects')} />
  return <div className="shell"><a className="skip" href="#workspace">Skip to content</a>
    <aside>{sidebar}</aside>
    <div className="workspace"><DashboardHeader user={user} project={project} title={title}
      openMenu={() => setPanel('menu')} openProfile={() => setPanel('profile')} />
      <main id="workspace" tabIndex={-1} aria-busy={navigation.state !== 'idle'}>
        <h1>{title}</h1>
        {!project ? <DataTable label="Accessible projects" rows={projects} rowKey={p => p.projectId}
          columns={[
            { key: 'name', heading: 'Project', cell: p => <Link to={'/projects/' + p.projectId}>{p.name}</Link> },
            { key: 'role', heading: 'Your role', cell: p => p.role ?? '—' },
            { key: 'status', heading: 'Status', cell: p => <StatusBadge status={p.isActive ? 'Active' : 'Inactive'} /> },
            { key: 'created', heading: 'Created', cell: p => new Date(p.createdAt).toLocaleDateString() },
          ]} empty={<EmptyState title="No projects yet"><p>Accept a project invitation to see it here.</p></EmptyState>} />
          : active === 'Overview' ? <section className="panel"><h2>{project.name}</h2>
            <dl className="details"><dt>Status</dt><dd><StatusBadge status={project.isActive ? 'Active' : 'Inactive'} /></dd>
              <dt>Your role</dt><dd>{project.role ?? '—'}</dd><dt>Project ID</dt><dd><code>{project.projectId}</code>
                <button className="icon-button" aria-label="Copy project ID" onClick={async () => {
                  try { await navigator.clipboard.writeText(project.projectId); notify('Project ID copied') }
                  catch { notify('Could not copy the project ID') }
                }}><Copy /></button></dd></dl></section>
          : <EmptyState title="View in development"><p>The {active.toLowerCase()} view is planned for a later phase.</p>
              <Link to={'/projects/' + project.projectId}>Back to overview</Link></EmptyState>}
      </main></div>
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
