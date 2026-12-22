import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useOutletContext, useRevalidator } from 'react-router-dom'
import { ArrowUpRight, Calendar, Pencil, Power, RefreshCw, TriangleAlert, Users } from 'lucide-react'
import { ApiError } from '../api/client'
import type { Project } from '../api/client'
import { projectBase } from '../api/overview'
import { renameProject, setProjectActive } from '../api/projects'
import { CopyButton } from '../components/Activity'
import { Button, Field } from '../components/Controls'
import { StatusBadge } from '../components/Feedback'
import { Modal } from '../components/Overlay'
import { ProjectRole } from '../components/ProjectRole'
import { ProjectTile } from '../components/ProjectTile'
import { useToast } from '../components/toast-context'
import { canManageSetup } from '../overview-model'
import { projectNameError, projectNameLimit, projectPermissions } from '../project-settings'
import { message } from '../routes'
import '../events.css'
import '../project-settings.css'

const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' })
const deactivation = 'Deactivation blocks new API keys, endpoint registration and delivery replays.'
const reactivation = 'Reactivation allows new API keys, endpoint registration and eligible delivery replays.'
const titles = {
  rename: 'Rename project',
  deactivate: 'Deactivate project',
  activate: 'Reactivate project',
}
type Change = keyof typeof titles

function ProjectDialog({ project, change, close }: { project: Project; change: Change; close: () => void }) {
  const [name, setName] = useState(project.name)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const navigate = useNavigate()
  const notify = useToast()
  const refresh = useRevalidator()
  const rename = change === 'rename'
  const invalid = rename ? projectNameError(name) : undefined
  const unchanged = rename && name.trim() === project.name
  const busy = saving || refresh.state !== 'idle'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || invalid || unchanged) return
    setSaving(true)
    setError('')
    try {
      if (rename) await renameProject(project.projectId, name.trim())
      else await setProjectActive(project.projectId, change === 'activate')
      notify(rename ? 'Project renamed' : change === 'activate' ? 'Project reactivated' : 'Project deactivated')
      close()
      void refresh.revalidate()
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) {
        void navigate('/login?returnTo=' + encodeURIComponent(location.pathname))
      } else {
        setError(message(problem))
        setSaving(false)
      }
    }
  }

  return <Modal title={titles[change]} onClose={close} locked={busy}>
    <form className="form-stack" onSubmit={submit}>
      {rename ?
        <Field name="name" label="Project name" required maxLength={projectNameLimit} readOnly={busy}
          value={name} onChange={event => { setName(event.target.value); setError('') }}
          onFocus={event => event.currentTarget.select()} error={invalid} /> :
        <>
          <p>{change === 'deactivate' ? 'Deactivate' : 'Reactivate'} <strong>{project.name}</strong>?</p>
          <p>{change === 'deactivate' ? deactivation + ' You can reactivate this project later.' : reactivation}</p>
        </>}
      {error && <p role="alert" className="error-text">{error}</p>}
      <div className="actions">
        <Button onClick={close} disabled={busy}>Cancel</Button>
        <Button type="submit" variant={change === 'deactivate' ? 'danger' : 'primary'}
          busy={busy} disabled={!!invalid || unchanged}>{rename ? 'Save changes' : titles[change]}</Button>
      </div>
    </form>
  </Modal>
}

export default function ProjectSettings() {
  const project = useOutletContext<Project>()
  const { projectId, name, isActive, role, createdAt } = project
  const permissions = projectPermissions(role)
  const [change, setChange] = useState<Change | null>(null)
  const refresh = useRevalidator()
  const refreshing = refresh.state !== 'idle'
  const statusChange = isActive ? 'deactivate' : 'activate'

  return <div className="events-page project-settings" aria-busy={refreshing}>
    <header className="overview-heading">
      <h1>Project settings</h1>
      <Button className="settings-refresh" aria-label="Refresh" aria-disabled={refreshing}
        onClick={refreshing ? undefined : () => void refresh.revalidate()}>
        <RefreshCw className={refreshing ? 'spin' : undefined} /><span>Refresh</span>
      </Button>
    </header>
    {refreshing && <span className="sr-only" role="status">Refreshing project settings…</span>}
    <section className="panel settings-identity" aria-label="Project details">
      <div className="settings-name">
        <ProjectTile id={projectId} />
        <h2>{name}</h2>
        <StatusBadge status={isActive ? 'Active' : 'Inactive'} />
      </div>
      {permissions.rename && <Button variant="primary" aria-haspopup="dialog" disabled={refreshing}
        onClick={() => setChange('rename')}><Pencil />Rename project</Button>}
      <dl>
        <div><dt>Project ID</dt><dd><code>{projectId}</code>
          <CopyButton label="Copy project ID" value={projectId} success="Project ID copied" />
        </dd></div>
        <div><dt>Created</dt><dd><Calendar /><time dateTime={createdAt}>{date.format(new Date(createdAt))}</time></dd></div>
        <div><dt>Your role</dt><dd><ProjectRole role={role} /></dd></div>
      </dl>
    </section>

    <section className="panel settings-section">
      <div>
        <h2><Users />Ownership</h2>
        <p>{permissions.transferOwnership ? 'Transfer ownership to an active admin from Members.' :
          'Only the project owner can transfer ownership to an active admin.'}</p>
      </div>
      <Link to={projectBase(projectId) + '/members'}>
        {canManageSetup(role) ? 'Manage members' : 'View members'} <ArrowUpRight />
      </Link>
    </section>

    {(permissions.changeStatus || !isActive) &&
      <section className={'panel settings-section' + (isActive ? ' settings-danger' : '')}>
        <div>
          {isActive ? <>
            <h2><TriangleAlert />Danger zone</h2>
            <p>{deactivation}<br />You can reactivate this project later.</p>
          </> : <>
            <h2><Power />Project inactive</h2>
            <p>{permissions.changeStatus ? reactivation : 'Ask an owner or admin to reactivate this project.'}</p>
          </>}
        </div>
        {permissions.changeStatus && <Button aria-haspopup="dialog" disabled={refreshing}
          onClick={() => setChange(statusChange)}><Power />{titles[statusChange]}</Button>}
      </section>}
    {change && <ProjectDialog project={project} change={change} close={() => setChange(null)} />}
  </div>
}
