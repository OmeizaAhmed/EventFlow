import { Link } from 'react-router-dom'
import { ChevronRight, Menu } from 'lucide-react'
import type { Project, User } from '../api/client'
import { ThemeSwitcher } from './ThemeSwitcher'

type Props = { project?: Project; title: string; user: User; openMenu: () => void; openProfile: () => void }
export function DashboardHeader({ project, title, user, openMenu, openProfile }: Props) {
  return <header className="dashboard-header">
    <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={openMenu}><Menu /></button>
    <nav aria-label="Breadcrumb">{project && <><Link to={'/projects/' + project.projectId}>{project.name}</Link><ChevronRight /></>}
      <span aria-current="page">{title}</span></nav>
    <ThemeSwitcher /><button className="avatar" onClick={openProfile} aria-label="Open profile">
      {user.firstName.slice(0, 1)}{user.lastName.slice(0, 1)}</button>
  </header>
}
