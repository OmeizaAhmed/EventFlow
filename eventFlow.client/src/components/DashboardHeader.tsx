import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronRight, Menu, UserPlus } from 'lucide-react'
import type { Project, User } from '../api/client'
import { endpointName, projectBase } from '../api/overview'
import type { Endpoint } from '../api/overview'
import { ThemeSwitcher } from './ThemeSwitcher'
import { Drawer } from './Overlay'
import { SignOut } from './SignOut'
import { Button } from './Controls'

export function AccountControls({ user }: { user: User }) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return <>
    <ThemeSwitcher />
    <button className="avatar" onClick={() => setOpen(true)} aria-label="Open profile" aria-haspopup="dialog">
      {user.firstName.slice(0, 1)}{user.lastName.slice(0, 1)}
    </button>
    {open && <Drawer title="Profile" onClose={close}>
      <h2>{user.firstName} {user.lastName}</h2><p>{user.email}</p>
      {user.roles.length > 0 && <p>{user.roles.join(', ')}</p>}
      <SignOut /><Button onClick={close}>Done</Button>
    </Drawer>}
  </>
}

type Props = { project: Project; endpoint?: Endpoint; title: string; user: User; openMenu: () => void; invite?: () => void }
export function DashboardHeader({ project, endpoint, title, user, openMenu, invite }: Props) {
  const { state } = useLocation()
  return <header className="dashboard-header">
    <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={openMenu}><Menu /></button>
    <nav aria-label="Breadcrumb">
      {title === 'Project overview' ? <>
        <Link to="/projects">Projects</Link><ChevronRight />
        <span aria-current="page" title={project.name}>{project.name}</span>
      </> : <>
        <Link to={'/projects/' + project.projectId}>{project.name}</Link><ChevronRight />
        {title === 'Event details' && <>
          <Link className="events-crumb" to={{ pathname: '/projects/' + project.projectId + '/events',
            search: state?.eventsSearch, hash: state?.eventsHash }}>Events</Link>
          <ChevronRight />
        </>}
        {title === 'Delivery details' && <>
          <Link className="events-crumb" to={{ pathname: '/projects/' + project.projectId + '/deliveries',
            search: state?.deliveriesSearch }}>Deliveries</Link>
          <ChevronRight />
        </>}
        {endpoint && <>
          <Link className="events-crumb" to={{ pathname: projectBase(project.projectId) + '/endpoints',
            search: state?.endpointsSearch }}>Endpoints</Link>
          <ChevronRight />
        </>}
        <span aria-current="page">{endpoint ? endpointName(endpoint) : title}</span>
      </>}
    </nav>
    {invite && <button className="invite-member" onClick={invite} aria-label="Invite member" aria-haspopup="dialog">
      <UserPlus /><span>Invite member</span>
    </button>}
    <AccountControls user={user} />
  </header>
}
