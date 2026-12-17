import { Link } from 'react-router-dom'
import { BookOpen, ChevronsUpDown, Layers } from 'lucide-react'
import type { Project } from '../api/client'
import { destinations, projectsLink } from './navigation'

type Props = { project?: Project; active: string; deadLetters?: number; switchProject: () => void; close: () => void }
export function Sidebar({ project, active, deadLetters, switchProject, close }: Props) {
  const base = project ? '/projects/' + project.projectId : ''
  const items = project ? destinations.filter(item => item.path !== '/api-keys' || ['Admin', 'Owner'].includes(project.role ?? '')) : [projectsLink]
  return <div className="sidebar-content"><Link className="wordmark" to="/projects" onClick={close}>EventFlow</Link>
    <button className="switch-project" onClick={switchProject}><Layers /><span>{project?.name ?? 'Select project'}</span><ChevronsUpDown /></button>
    <nav aria-label="Workspace">{[...new Set(items.map(item => item.group))].map(group => <section key={group}>
      <h2>{group}</h2>{items.filter(item => item.group === group).map(item =>
        <Link key={item.name} to={base + item.path} aria-current={item.name === active ? 'page' : undefined} onClick={close}>
          <item.icon aria-hidden="true" />{item.name}
          {item.name === 'Dead letters' && deadLetters !== undefined && <span className="nav-count">{deadLetters.toLocaleString()}</span>}
        </Link>)}</section>)}</nav>
    <a className="documentation" href="https://github.com/OmeizaAhmed/EventFlow/blob/HEAD/README.md"><BookOpen />Documentation</a>
  </div>
}
