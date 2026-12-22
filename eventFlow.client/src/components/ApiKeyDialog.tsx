import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import type { Project } from '../api/client'
import { getKey, issueKey, revokeKey } from '../api/keys'
import type { ApiKey } from '../api/keys'
import { keyDate, keyStatus, keyTime } from '../key-directory'
import { Button } from './Controls'
import { Modal } from './Overlay'
import { SecretReveal } from './SecretReveal'
import { useToast } from './toast-context'

export type KeyAction = { kind: 'Generate' } | { kind: 'Rotate' | 'Revoke'; key: ApiKey }
type Props = { action: KeyAction; project: Project; close: () => void; refresh?: () => void; now?: number }

// Rotation returns the replacement only. Read the old key for its exact deadline
// without allowing a failed refresh to interrupt the one-time reveal.
function RotationDeadline({ previous }: { previous: ApiKey }) {
  const [deadline, setDeadline] = useState<string | null>()
  useEffect(() => {
    const controller = new AbortController()
    getKey(previous.projectId, previous.apiKeyId, controller.signal)
      .then(key => { if (!controller.signal.aborted) setDeadline(key.revokedAt) })
      .catch(() => { if (!controller.signal.aborted) setDeadline(null) })
    return () => controller.abort()
  }, [previous])
  if (deadline === undefined) return <p role="status">Checking the previous key’s revocation time…</p>
  return <p role="status">{deadline ? <>
    <code>{previous.keyPrefix}</code> is scheduled for revocation on{' '}
    <time dateTime={deadline}>{keyDate.format(new Date(deadline))} at {keyTime.format(new Date(deadline))}</time>.
  </> : 'Check the previous key’s revocation time in API keys after saving this key.'}</p>
}

export function ApiKeyDialog({ project, action, close, refresh, now }: Props) {
  const key = action.kind === 'Generate' ? undefined : action.key
  const revoking = action.kind === 'Revoke'
  const [isLive, setLive] = useState(key?.isLive ?? true)
  const [busy, setBusy] = useState(false)
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const notify = useToast()
  const expired = key && now !== undefined && keyStatus(key, now) === 'Revoked'
  const title = action.kind + ' API key'

  function finish() {
    setSecret('')
    close()
    refresh?.()
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || secret || expired || (!revoking && !project.isActive)) return
    setBusy(true)
    setError('')
    try {
      if (action.kind === 'Revoke') {
        await revokeKey(project.projectId, action.key.apiKeyId)
        notify('API key revoked')
        finish()
      } else {
        const value = await issueKey(project.projectId, isLive, key?.apiKeyId)
        if (!value) throw new Error()
        setSecret(value)
      }
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) {
        void navigate('/login?returnTo=' + encodeURIComponent(location.pathname + location.search))
      } else if (problem instanceof ApiError && problem.status < 500) {
        setError(problem.message)
      } else {
        setError('The result could not be confirmed. Refresh API keys before trying again.')
      }
    } finally {
      setBusy(false)
    }
  }
  return <Modal title={secret ? 'Save API key' : title} onClose={close} locked={busy || !!secret}>
    {secret ? <>
      {action.kind === 'Rotate' && <RotationDeadline previous={action.key} />}
      <SecretReveal secret={secret} acknowledge={finish} />
    </> : <form className="form-stack" onSubmit={submit}>
      {key && <code>{key.keyPrefix}</code>}
      {revoking ? <p>Revoking this key immediately stops integrations that use it. This cannot be undone.</p> : <>
        {key ? <p>The old key will work for one more hour. Update integrations with the new key before that hour ends.</p>
          : <p>Generate a key for {project.name}. You’ll see the full key only once.</p>}
        <label className="field">Key type
          <select value={isLive ? 'Live' : 'Test'} disabled={busy} onChange={e => setLive(e.target.value === 'Live')}>
            <option>Live</option><option>Test</option>
          </select>
        </label>
        <p className="muted">{isLive ? 'Live keys can publish events and trigger webhook deliveries.'
          : 'Test keys cannot publish events.'}</p>
        {!project.isActive && <p>Activate this project before generating or rotating keys.</p>}
      </>}
      {expired && <p role="status">This key has already been revoked.</p>}
      {error && <p role="alert" className="error-text">{error}</p>}
      <div className="actions">
        <Button disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" variant={revoking ? 'danger' : 'primary'} busy={busy}
          disabled={expired || (!revoking && !project.isActive)}>{title}</Button>
      </div>
    </form>}
  </Modal>
}
