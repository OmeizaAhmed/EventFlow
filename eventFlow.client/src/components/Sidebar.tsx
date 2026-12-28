import { Link } from 'react-router-dom'
import { ArrowUpRight, BookOpen, ChevronsUpDown } from 'lucide-react'
import { ProjectTile } from './ProjectTile'
import { canManageSetup } from '../overview-model'
import type { Project } from '../api/client'
import { destinations } from './navigation'
import { docsPath } from '../documentation'

type Props = { project: Project; active: string; unreadCount?: number; switchProject: () => void; close: () => void }
export function Sidebar({ project, active, unreadCount, switchProject, close }: Props) {
  const base = '/projects/' + project.projectId
  const items = destinations.filter(item => item.path !== '/api-keys' || canManageSetup(project.role))
  return <div className="sidebar-content">
    <Link className="wordmark" to="/projects" onClick={close} data-hint="Projects"><span>EventFlow</span></Link>
    <button className="switch-project" onClick={switchProject} aria-haspopup="dialog"
      aria-label={'Switch project, ' + project.name} data-hint={project.name}>
      <ProjectTile id={project.projectId} /><span>{project.name}</span><ChevronsUpDown />
    </button>
    <nav aria-label="Workspace">{[...new Set(items.map(item => item.group))].map(group => <section key={group}>
      {group !== 'Workspace' && <h2><span>{group}</span></h2>}
      {items.filter(item => item.group === group).map(item => {
        const count = item.name === 'Dead letters' && unreadCount ? unreadCount.toLocaleString() : ''
        return <Link key={item.name} to={base + item.path} aria-current={item.name === active ? 'page' : undefined}
          onClick={close} data-hint={count ? item.name + ' (' + count + ' unread)' : item.name}>
          <item.icon aria-hidden="true" /><span>{item.name}</span>
          {count && <span className="nav-count" title={count + ' unread'}>{count}<span className="sr-only"> unread</span></span>}
        </Link>
      })}
    </section>)}</nav>
    <a className="documentation" href={docsPath('', project.projectId)} target="_blank" rel="noreferrer"
      aria-label="Documentation (opens in a new tab)" data-hint="Documentation">
      <BookOpen /><span>Documentation</span><ArrowUpRight />
    </a>
  </div>
}
