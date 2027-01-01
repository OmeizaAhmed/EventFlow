import { useState } from 'react'
import { Link, useOutlet, useLoaderData, useLocation, useNavigation, useRouteLoaderData } from 'react-router-dom'
import type { deliveriesLoader, deliveryDetailsLoader, endpointDetailsLoader, overviewLoader } from '../overview-loaders'
import { workspaceLoader } from '../routes'
import { PageError } from '../components/RouteError'
import { Sidebar } from '../components/Sidebar'
import { Button } from '../components/Controls'
import { DeadLetterContext, useDeadLetters } from '../components/useDeadLetters'
import { DashboardHeader } from '../components/DashboardHeader'
import { destinations } from '../components/navigation'
import { Drawer, Modal } from '../components/Overlay'
import { OverviewAction } from '../components/OverviewAction'
import { canManageSetup } from '../overview-model'
import '../sidebar.css'

const sidebarKey = 'eventflow.sidebarCollapsed'

function readSidebarPreference() {
  try { return localStorage.getItem(sidebarKey) === 'true' }
  catch { return false }
}

export default function Workspace() {
  const { user, projects, project } = useLoaderData<typeof workspaceLoader>()
  const location = useLocation()
  const navigation = useNavigation()
  const [panel, setPanel] = useState<'menu' | 'closing-menu' | 'switching-project' | 'projects' | 'invite' | null>(null)
  const [collapsed, setCollapsed] = useState(readSidebarPreference)
  const outlet = useOutlet(project)
  const overview = useRouteLoaderData<typeof overviewLoader>('overview')
  const endpointDetails = useRouteLoaderData<typeof endpointDetailsLoader>('endpoint-details')
  const deliveries = useRouteLoaderData<typeof deliveriesLoader>('deliveries')
  const deliveryDetails = useRouteLoaderData<typeof deliveryDetailsLoader>('delivery-details')
  const unread = useDeadLetters(project, deliveryDetails?.detail.delivery)
  const suffix = location.pathname.split('/')[3]
  const path = suffix ? '/' + suffix : ''
  const replay = suffix === 'dead-letters'
  const deadLetters = replay || deliveries?.query.status === 'DeadLetter'
  const section = destinations.find(item => item.path === (deadLetters ? '/deliveries?status=DeadLetter' : path))
  if (!project || !section) return <PageError status={404} />
  if (section.path === '/api-keys' && !canManageSetup(project.role)) return <PageError status={403} />
  const active = section.name
  const detail = !!location.pathname.split('/')[4]
  const title = replay ? location.pathname.split('/')[5]?.slice(0, 8) || 'Replay history'
    : detail && active === 'Events' ? 'Event details' : detail && active === 'Deliveries' ? 'Delivery details' : active === 'Overview' ? 'Project overview' : active
  function toggleSidebar() {
    setCollapsed(!collapsed)
    try { localStorage.setItem(sidebarKey, String(!collapsed)) } catch { /* The toggle still works without storage. */ }
  }
  const close = () => setPanel(null)
  const closeMenu = () => setPanel(current => current === 'menu' ? 'closing-menu' : current)
  const switchProject = () => setPanel(panel === 'menu' ? 'switching-project' : 'projects')
  const exitingMenu = panel === 'closing-menu' || panel === 'switching-project'
  const finishExit = () => setPanel(panel === 'switching-project' ? 'projects' : null)
  const invite = overview && canManageSetup(project.role) ? () => setPanel('invite') : undefined
  const sidebar = <Sidebar project={project} active={active} close={closeMenu} switchProject={switchProject}
    unreadCount={unread.count} />
  return <div className="shell" data-collapsed={collapsed}><a className="skip" href="#workspace">Skip to content</a>
    <aside id="workspace-sidebar">{sidebar}</aside>
    <div className="workspace"><DashboardHeader user={user} project={project} title={title} endpoint={endpointDetails?.endpoint}
      openMenu={() => setPanel('menu')} collapsed={collapsed} toggleSidebar={toggleSidebar} invite={invite} />
      <main id="workspace" tabIndex={-1} aria-busy={navigation.state !== 'idle'}>
        {unread.error && <p className="read-error" role="alert">
          Could not mark this dead letter as read. {unread.error} <Button onClick={unread.retry}>Try again</Button>
        </p>}
        <DeadLetterContext value={unread}>
          <div key={project.projectId}>{outlet}</div>
        </DeadLetterContext>
      </main></div>
    {(panel === 'menu' || exitingMenu) && <Drawer title="Navigation" className="navigation-drawer"
      onClose={closeMenu} onExitComplete={exitingMenu ? finishExit : undefined}>{sidebar}</Drawer>}
    {panel === 'invite' && invite && <OverviewAction key={project.projectId} action="Invite member"
      project={project} onClose={close} />}
    {panel === 'projects' && <Modal title="Switch project" onClose={close}>
      <div className="project-list">{projects.map(p => <Link to={'/projects/' + p.projectId} onClick={close} key={p.projectId}>
        {p.name}<span>{p.role}</span></Link>)}</div><Link to="/projects" onClick={close}>View all projects</Link>
    </Modal>}
  </div>
}
