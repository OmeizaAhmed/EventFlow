import { useState } from 'react'
import { Link, useFetcher, useLoaderData, useNavigation, useSearchParams } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, BookOpen, ChevronDown, Plus, Search } from 'lucide-react'
import type { Project } from '../api/client'
import { projectBase } from '../api/overview'
import { CopyId } from '../components/Activity'
import { Button, Field } from '../components/Controls'
import { AccountControls } from '../components/DashboardHeader'
import { DataTable } from '../components/DataTable'
import { EmptyState, StatusBadge } from '../components/Feedback'
import { documentationUrl } from '../components/navigation'
import { Modal } from '../components/Overlay'
import { ProjectTile } from '../components/ProjectTile'
import { projectDirectory, roleLabel, roles, statuses } from '../project-directory'
import type { workspaceLoader } from '../routes'
import '../projects.css'

const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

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

function ProjectDirectory({ projects }: { projects: Project[] }) {
  const [params, setParams] = useSearchParams()
  const { query, role, status, ascending, counts, rows } = projectDirectory(projects, params)

  function update(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true, preventScrollReset: true })
  }

  return <>
    <div className="projects-toolbar">
      <div role="group" aria-label="Project status" className="project-statuses">
        {statuses.map(name =>
          <button key={name} aria-pressed={status === name}
            onClick={() => update('status', name === 'All' ? '' : name)}>
            {name} <span>{counts[name]}</span>
          </button>
        )}
      </div>
      <div className="project-filters">
        <label>
          <Search aria-hidden="true" />
          <input type="search" aria-label="Search by name or ID" placeholder="Search by name or ID"
            value={query} onChange={event => update('q', event.target.value)} />
        </label>
        <label>
          <select aria-label="Filter by role" value={role} onChange={event => update('role', event.target.value)}>
            <option value="">All roles</option>
            {roles.map(name => <option key={name} value={name}>{roleLabel(name)}</option>)}
          </select>
          <ChevronDown aria-hidden="true" />
        </label>
      </div>
    </div>
    <p role="status" className="sr-only">{rows.length} {rows.length === 1 ? 'project' : 'projects'} shown</p>
    {!rows.length ? <EmptyState title="No matching projects">
      <p>Try a different name, ID or filter.</p>
      <Button onClick={() => setParams(ascending ? { sort: 'oldest' } : {}, { replace: true })}>Clear filters</Button>
    </EmptyState> :
      <DataTable label="Accessible projects" rows={rows} rowKey={p => p.projectId} empty={null}
        columns={[
          { key: 'project', heading: 'Project', cell: p =>
            <div className="project-identity">
              <ProjectTile id={p.projectId} />
              <div>
                <Link to={projectBase(p.projectId)}>{p.name}</Link>
                <CopyId value={p.projectId} />
              </div>
            </div> },
          { key: 'role', heading: 'Your role', cell: p => roleLabel(p.role) },
          { key: 'status', heading: 'Status', cell: p => <StatusBadge status={p.isActive ? 'Active' : 'Inactive'} /> },
          { key: 'created', heading: 'Created', sort: { ascending, toggle: () => update('sort', ascending ? '' : 'oldest') },
            cell: p => <time dateTime={p.createdAt}>{dateFormat.format(new Date(p.createdAt))}</time> },
          { key: 'open', heading: 'Actions', hideHeading: true, cell: p =>
            <Link className="open-project" to={projectBase(p.projectId)} aria-label={'Open ' + p.name}>
              Open <ArrowRight aria-hidden="true" />
            </Link> },
        ]} />}
  </>
}

export default function Projects() {
  const { user, projects } = useLoaderData<typeof workspaceLoader>()
  const navigation = useNavigation()
  const [creating, setCreating] = useState(false)

  return <div className="projects-page">
    <a className="skip" href="#workspace">Skip to content</a>
    <header className="projects-header">
      <div>
        <Link className="wordmark" to="/projects">EventFlow</Link>
        <a className="projects-docs" href={documentationUrl} target="_blank" rel="noreferrer"
          aria-label="Documentation (opens in a new tab)">
          <BookOpen aria-hidden="true" /><span>Documentation</span><ArrowUpRight aria-hidden="true" />
        </a>
        <AccountControls user={user} />
      </div>
    </header>
    <main id="workspace" tabIndex={-1} aria-busy={navigation.state !== 'idle'}>
      <div className="actions">
        <h1>Projects</h1>
        <Button variant="primary" onClick={() => setCreating(true)} aria-haspopup="dialog">
          <Plus aria-hidden="true" />Create project
        </Button>
      </div>
      {projects.length ? <ProjectDirectory projects={projects} /> :
        <EmptyState title="No projects yet"><p>Create a project or accept an invitation to get started.</p></EmptyState>}
    </main>
    {creating && <CreateProjectDialog close={() => setCreating(false)} />}
  </div>
}
