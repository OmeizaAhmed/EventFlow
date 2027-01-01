import { useState } from 'react'
import { Link, useLocation, useRevalidator } from 'react-router-dom'
import { ChevronRight, Menu, PanelLeftClose, PanelLeftOpen, UserPlus } from 'lucide-react'
import type { Project, User } from '../api/client'
import { endpointName, projectBase } from '../api/overview'
import type { Endpoint } from '../api/overview'
import { ThemeSwitcher } from './ThemeSwitcher'
import { ProfileDrawer } from './ProfileDrawer'
import { Notifications } from './Notifications'
import { initials } from '../profile'
import { batchPath, deadPath, historyPath } from '../api/recovery'
import { validId } from '../delivery-history'

export function AccountControls({ user, project }: { user: User; project?: Project }) {
  const [open, setOpen] = useState(false)
  const refresh = useRevalidator()
  // Use the PATCH response until the workspace loader returns fresh account and roster data.
  const [saved, setSaved] = useState<{ previous: User; updated: User }>()
  const account = saved?.previous === user ? saved.updated : user
  function update(updated: User) {
    setSaved({ previous: user, updated })
    void refresh.revalidate()
  }
  return <>
    <ThemeSwitcher />
    <Notifications key={user.userId} />
    <button className="avatar" onClick={() => setOpen(true)} aria-label="Open profile" aria-haspopup="dialog">
      {initials(account)}
    </button>
    {open && <ProfileDrawer user={account} project={project} onClose={() => setOpen(false)} onSave={update} />}
  </>
}

type Props = {
  project: Project; endpoint?: Endpoint; title: string; user: User; invite?: () => void
  openMenu: () => void; collapsed: boolean; toggleSidebar: () => void
}
export function DashboardHeader({ project, endpoint, title, user, openMenu, collapsed, toggleSidebar, invite }: Props) {
  const { state, pathname } = useLocation()
  const replays = historyPath(project.projectId)
  const inReplay = pathname.startsWith(replays)
  const originBatch = state?.batchId && validId(state.batchId) ? state.batchId : null
  const toggleLabel = collapsed ? 'Expand sidebar' : 'Collapse sidebar'
  return <header className="dashboard-header">
    <button className="icon-button sidebar-toggle" type="button" aria-label={toggleLabel} title={toggleLabel}
      aria-controls="workspace-sidebar" aria-expanded={!collapsed} onClick={toggleSidebar}>
      {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
    </button>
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
        {inReplay && <>
          <Link className="events-crumb" to={state?.incidentSearch
            ? { pathname: projectBase(project.projectId) + '/deliveries', search: state.incidentSearch }
            : deadPath(project.projectId)}>Dead letters</Link><ChevronRight />
          {title !== 'Replay history' && <>
            <Link className="events-crumb" to={{ pathname: replays, search: state?.historySearch }} state={state}>Replay history</Link>
            <ChevronRight />
          </>}
        </>}
        {title === 'Delivery details' && originBatch && <>
          <Link className="events-crumb" to={{ pathname: batchPath(project.projectId, originBatch), search: state.batchSearch }}
            state={state}>Replay {originBatch.slice(0, 8)}</Link><ChevronRight />
        </>}
        {title === 'Delivery details' && !originBatch && <>
          <Link className="events-crumb" to={{ pathname: '/projects/' + project.projectId + '/deliveries',
            search: state?.deliveriesSearch }}>{state?.deliveriesSearch?.includes('status=DeadLetter') ? 'Dead letters' : 'Deliveries'}</Link>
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
    <AccountControls user={user} project={project} />
  </header>
}
