import { Link } from 'react-router-dom'
import { ArrowUpRight, BookOpen, ChevronsUpDown } from 'lucide-react'
import { ProjectTile } from './ProjectTile'
import { canManageSetup } from '../overview-model'
import type { Project } from '../api/client'
import { destinations, documentationUrl } from './navigation'

type Props = { project: Project; active: string; deadLetters?: number; switchProject: () => void; close: () => void }
export function Sidebar({ project, active, deadLetters, switchProject, close }: Props) {
  const base = '/projects/' + project.projectId
  const items = destinations.filter(item => item.path !== '/api-keys' || canManageSetup(project.role))
  return <div className="sidebar-content"><Link className="wordmark" to="/projects" onClick={close}>EventFlow</Link>
    <button className="switch-project" onClick={switchProject} aria-haspopup="dialog">
      <ProjectTile id={project.projectId} /><span>{project.name}</span><ChevronsUpDown />
    </button>
    <nav aria-label="Workspace">{[...new Set(items.map(item => item.group))].map(group => <section key={group}>
      {group !== 'Workspace' && <h2>{group}</h2>}{items.filter(item => item.group === group).map(item =>
        <Link key={item.name} to={base + item.path} aria-current={item.name === active ? 'page' : undefined} onClick={close}>
          <item.icon aria-hidden="true" />{item.name}
          {item.name === 'Dead letters' && !!deadLetters && <span className="nav-count">{deadLetters.toLocaleString()}</span>}
        </Link>)}</section>)}</nav>
    <a className="documentation" href={documentationUrl} target="_blank" rel="noreferrer"><BookOpen />Documentation<ArrowUpRight /></a>
  </div>
}
