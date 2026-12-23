import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Check, Pencil } from 'lucide-react'
import { ApiError } from '../api/client'
import type { Project, User } from '../api/client'
import { projectBase } from '../api/overview'
import { editProfile, getProfileProjects } from '../api/profile'
import { initials, nameLimit, profileChanges, profileProjects } from '../profile'
import type { Names } from '../profile'
import { CopyButton } from './Activity'
import { Button, Field } from './Controls'
import { Skeleton } from './Feedback'
import { Drawer, Modal } from './Overlay'
import { ProjectRole } from './ProjectRole'
import { ProjectTile } from './ProjectTile'
import { SignOut } from './SignOut'
import { ThemeSwitcher } from './ThemeSwitcher'
import { useApiError } from './useApiError'
import '../profile.css'

type ProfileProps = { user: User; onClose: () => void; onSave: (user: User) => void }

function EditProfile({ user, onClose, onSave }: ProfileProps) {
  const [draft, setDraft] = useState<Names>({ firstName: user.firstName, lastName: user.lastName })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Partial<Names>>({})
  const describeError = useApiError()
  const { changes, errors, canSave } = profileChanges(user, draft)

  function change(field: keyof Names, value: string) {
    setDraft({ ...draft, [field]: value })
    setFieldErrors({ ...fieldErrors, [field]: undefined })
    setError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !canSave) return
    setBusy(true)
    setError('')
    try {
      onSave(await editProfile(changes))
    } catch (problem) {
      const fields = problem instanceof ApiError ? problem.errors : undefined
      const firstName = fields?.firstName?.[0]
      const lastName = fields?.lastName?.[0]
      if (firstName || lastName) setFieldErrors({ firstName, lastName })
      else setError(describeError(problem))
      setBusy(false)
    }
  }

  return <Modal title="Edit profile" className="profile-editor" onClose={onClose} locked={busy}>
    <form className="form-stack" onSubmit={submit}>
      <Field label="First name" name="firstName" autoComplete="given-name" required maxLength={nameLimit}
        value={draft.firstName} readOnly={busy} onChange={event => change('firstName', event.target.value)}
        error={errors.firstName ?? fieldErrors.firstName} />
      <Field label="Last name" name="lastName" autoComplete="family-name" required maxLength={nameLimit}
        value={draft.lastName} readOnly={busy} onChange={event => change('lastName', event.target.value)}
        error={errors.lastName ?? fieldErrors.lastName} />
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="actions">
        <Button disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant="primary" type="submit" disabled={!canSave} busy={busy}>Save changes</Button>
      </div>
    </form>
  </Modal>
}

function ProjectAccess({ project, onClose }: { project?: Project; onClose: () => void }) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ items: Project[] } | { error: string }>()
  const describeError = useApiError()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    getProfileProjects(signal).then(({ items }) => {
      if (!signal.aborted) setResult({ items })
    }).catch(problem => {
      if (!signal.aborted) setResult({ error: describeError(problem) })
    })
    return () => controller.abort()
  }, [attempt, describeError])

  const projects = result && 'items' in result ? profileProjects(result.items, project) : []
  return <section className="profile-access">
    <div className="actions">
      <h3>Project access</h3>
      <Link to="/projects" onClick={onClose}>View all <ArrowUpRight /></Link>
    </div>
    {!result ? <Skeleton label="Loading project access" /> :
      'error' in result ? <div className="profile-retry">
        <p role="alert" className="error-text">{result.error}</p>
        <Button onClick={() => { setResult(undefined); setAttempt(attempt + 1) }}>Try again</Button>
      </div> :
      !projects.length ? <p className="muted">You don’t have access to any projects yet.</p> :
      <ul>{projects.map(item => <li key={item.projectId}>
        <Link to={projectBase(item.projectId)} onClick={onClose}>
          <ProjectTile id={item.projectId} />
          <span>{item.name}</span>
          <span className="profile-role"><ProjectRole role={item.role} /></span>
        </Link>
      </li>)}</ul>}
  </section>
}

export function ProfileDrawer({ user, project, onClose, onSave }: ProfileProps & { project?: Project }) {
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const [copyError, setCopyError] = useState('')
  function save(updated: User) {
    onSave(updated)
    setEditing(false)
    setSaved(true)
  }

  return <>
    <Drawer title="Profile" className="profile-drawer" onClose={onClose}>
      <section className="profile-identity">
        <div className="profile-person">
          <span className="profile-initials" aria-hidden="true">{initials(user)}</span>
          <div>
            <h3>{user.firstName} {user.lastName}</h3>
            <div className="profile-copy">
              <p className="muted">{user.email}</p>
              <CopyButton value={user.email} label="Copy email" success="Email copied" onError={setCopyError} />
            </div>
          </div>
        </div>
        <dl>
          <dt>User ID</dt>
          <dd className="profile-copy">
            <code>{user.userId}</code>
            <CopyButton value={user.userId} label="Copy user ID" success="User ID copied" onError={setCopyError} />
          </dd>
          {user.roles.length > 0 && <><dt>Account roles</dt><dd>{user.roles.join(', ')}</dd></>}
        </dl>
        {copyError && <p role="alert" className="error-text">{copyError}</p>}
      </section>
      <ProjectAccess project={project} onClose={onClose} />
      <section className="profile-appearance">
        <h3>Appearance</h3>
        <ThemeSwitcher expanded />
      </section>
      <footer>
        <p role="status">{saved && <><Check />Profile updated</>}</p>
        <Button variant="primary" aria-haspopup="dialog" onClick={() => { setSaved(false); setEditing(true) }}>
          <Pencil />Edit profile
        </Button>
        <SignOut />
      </footer>
    </Drawer>
    {editing && <EditProfile user={user} onClose={() => setEditing(false)} onSave={save} />}
  </>
}
