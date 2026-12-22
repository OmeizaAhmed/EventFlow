import { useState } from 'react'
import { Link, useOutlet, useLoaderData, useLocation, useNavigation, useRouteLoaderData } from 'react-router-dom'
import type { keyActivityLoader, deliveriesLoader, deliveryDetailsLoader, endpointDetailsLoader, endpointsLoader, eventDetailsLoader, eventsLoader, overviewLoader } from '../overview-loaders'
import { workspaceLoader } from '../routes'
import { PageError } from '../components/RouteError'
import { Sidebar } from '../components/Sidebar'
import { DashboardHeader } from '../components/DashboardHeader'
import { destinations } from '../components/navigation'
import { Drawer, Modal } from '../components/Overlay'
import { EmptyState } from '../components/Feedback'
import { OverviewAction } from '../components/OverviewAction'
import { canManageSetup } from '../overview-model'

export default function Workspace() {
  const { user, projects, project } = useLoaderData<typeof workspaceLoader>()
  const location = useLocation()
  const navigation = useNavigation()
  const [panel, setPanel] = useState<'menu' | 'projects' | 'invite' | null>(null)
  const outlet = useOutlet(project)
  const keys = useRouteLoaderData<typeof keyActivityLoader>('api-keys')
  const overview = useRouteLoaderData<typeof overviewLoader>('overview')
  const history = useRouteLoaderData<typeof eventsLoader>('events')
  const endpoints = useRouteLoaderData<typeof endpointsLoader>('endpoints')
  const endpointDetails = useRouteLoaderData<typeof endpointDetailsLoader>('endpoint-details')
  const deliveries = useRouteLoaderData<typeof deliveriesLoader>('deliveries')
  const deliveryDetails = useRouteLoaderData<typeof deliveryDetailsLoader>('delivery-details')
  const eventDetails = useRouteLoaderData<typeof eventDetailsLoader>('event-details')
  const suffix = location.pathname.split('/')[3]
  const path = suffix ? '/' + suffix : ''
  const deadLetters = deliveries?.query.status === 'DeadLetter'
  const section = destinations.find(item => item.path === (deadLetters ? path + '?status=DeadLetter' : path))
  if (!project || !section) return <PageError status={404} />
  if (section.path === '/api-keys' && !canManageSetup(project.role)) return <PageError status={403} />
  const active = section.name
  const detail = !!location.pathname.split('/')[4]
  const title = detail && active === 'Events' ? 'Event details' : detail && active === 'Deliveries' ? 'Delivery details' : active === 'Overview' ? 'Project overview' : active
  const close = () => setPanel(null)
  const invite = overview && canManageSetup(project.role) ? () => setPanel('invite') : undefined
  const sidebar = <Sidebar project={project} active={active} close={close} switchProject={() => setPanel('projects')}
    deadLetters={keys?.deadLetters ?? endpointDetails?.deadLetters ?? endpoints?.deadLetters ?? deliveryDetails?.deadLetters ?? deliveries?.deadLetters ?? eventDetails?.deadLetters ?? history?.deadLetters ?? overview?.groups.find(group => group.status === 'DeadLetter')?.result?.totalCount} />
  return <div className="shell"><a className="skip" href="#workspace">Skip to content</a>
    <aside>{sidebar}</aside>
    <div className="workspace"><DashboardHeader user={user} project={project} title={title} endpoint={endpointDetails?.endpoint}
      openMenu={() => setPanel('menu')} invite={invite} />
      <main id="workspace" tabIndex={-1} aria-busy={navigation.state !== 'idle'}>
        {!['/members', '/settings'].includes(path) ? <div key={project.projectId}>{outlet}</div>
          : <><h1>{title}</h1><EmptyState title="View in development"><p>The {active.toLowerCase()} view is planned for a later phase.</p>
              <Link to={'/projects/' + project.projectId}>Back to overview</Link></EmptyState></>}
      </main></div>
    {panel === 'menu' && <Drawer title="Navigation" onClose={close}>{sidebar}</Drawer>}
    {panel === 'invite' && invite && <OverviewAction key={project.projectId} action="Invite member"
      project={project} onClose={close} />}
    {panel === 'projects' && <Modal title="Switch project" onClose={close}>
      <div className="project-list">{projects.map(p => <Link to={'/projects/' + p.projectId} onClick={close} key={p.projectId}>
        {p.name}<span>{p.role}</span></Link>)}</div><Link to="/projects" onClick={close}>View all projects</Link>
    </Modal>}
  </div>
}
