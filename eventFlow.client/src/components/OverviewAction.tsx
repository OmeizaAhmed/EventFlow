import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import type { Project } from '../api/client'
import type { Endpoint } from '../api/overview'
import { createEndpoint, publish, subscribe } from '../api/overview'
import { invite } from '../api/members'
import { validId } from '../delivery-history'
import { assignableRoles } from '../member-directory'
import { roleLabel } from '../project-directory'
import { message } from '../routes'
import { endpointUrlError } from '../endpoint-directory'
import { ApiKeyDialog } from './ApiKeyDialog'
import { SecretReveal } from './SecretReveal'
import { Modal } from './Overlay'
import { Button, Field } from './Controls'
import { useToast } from './toast-context'

export type Action = 'Add endpoint' | 'Publish event' | 'Generate API key' | 'Invite member' | 'Subscribe endpoint'

export function OverviewAction({
  project,
  endpoints = [],
  action,
  onClose,
  refresh,
}: {
  project: Project
  endpoints?: Endpoint[]
  action: Action
  onClose: () => void
  refresh?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [secret, setSecret] = useState('')
  const [endpoint, setEndpoint] = useState('')
  const [error, setError] = useState('')
  const [byId, setById] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const submission = useRef({ type: '', raw: '', key: crypto.randomUUID() })
  const notify = useToast()
  const navigate = useNavigate()
  const subscription = action === 'Subscribe endpoint' || (action === 'Add endpoint' && !!endpoint)
  const title = secret ? 'Save signing secret' : subscription ? 'Subscribe endpoint' : action
  if (action === 'Generate API key') {
    return <ApiKeyDialog project={project} action={{ kind: 'Generate' }} close={onClose} refresh={refresh} />
  }
  function close() {
    if (busy || secret) return
    if (accepted || endpoint) refresh?.()
    onClose()
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = new FormData(e.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '').trim()
    setBusy(true)
    setError('')
    try {
      if (action === 'Publish event') {
        const type = field('eventType'),
          raw = field('payload')
        try {
          if (JSON.parse(raw) === null) throw Error()
        } catch {
          setError('Enter a valid, non-null JSON payload.')
          return
        }
        if (type !== submission.current.type || raw !== submission.current.raw)
          submission.current = { type, raw, key: crypto.randomUUID() }
        await publish(project.projectId, type, raw, field('apiKey'), submission.current.key)
        setAccepted(true)
        return
      } else if (subscription) {
        if (!field('eventType')) return setError('Enter an event type.')
        await subscribe(project.projectId, endpoint || field('endpointId'), field('eventType'))
        notify('Endpoint subscribed')
        onClose()
      } else if (action === 'Add endpoint') {
        const invalid = endpointUrlError(field('url'))
        if (invalid || !field('description')) return setError(invalid ?? 'Enter a description.')
        const created = await createEndpoint(project.projectId, field('url'), field('description'))
        setEndpoint(created.endpointId)
        setSecret(created.signingSecret)
        // Keep the one-time secret visible even if a list refresh would fail.
        return
      } else {
        const inviteeId = field('inviteeId')
        if (byId && (!inviteeId || !validId(inviteeId))) return setError('Enter a complete user ID.')
        await invite(project.projectId, byId ? { inviteeId } : { email: field('email') }, field('role'))
        notify('Invitation created')
        onClose()
      }
      refresh?.()
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401 && action !== 'Publish event') {
        void navigate('/login?returnTo=' + encodeURIComponent(location.pathname))
      } else
        setError(
          problem instanceof ApiError && action === 'Publish event' && [401, 403].includes(problem.status)
            ? 'Use an active live API key for this project.'
            : message(problem),
        )
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={title} onClose={close} locked={!!secret || busy}>
      {secret ? (
        <SecretReveal secret={secret} acknowledge={() => { setSecret(''); setError('') }} />
      ) : accepted ? (
        <>
          <p role="status">Event accepted for processing.</p>
          <Button onClick={close}>Refresh event history</Button>
        </>
      ) : (
        <form className="form-stack" onSubmit={submit} key={title}>
          {action === 'Publish event' && (
            <>
              <p>Publishing requires a live project key and can trigger real downstream actions.</p>
              <Field label="Event type" name="eventType" required maxLength={100} />
              <label className="field">
                JSON payload
                <textarea name="payload" rows={5} required defaultValue="{}" />
              </label>
              <Field label="Live API key" name="apiKey" autoComplete="off" type="password" required />
            </>
          )}
          {action === 'Subscribe endpoint' && (
            <label className="field">
              Endpoint
              <select name="endpointId" required>
                {endpoints.filter(item => item.isActive).map(item =>
                  <option key={item.endpointId} value={item.endpointId}>
                    {item.description || item.url} · {item.endpointId.slice(0, 8)}
                  </option>
                )}
              </select>
            </label>
          )}
          {subscription ? (
            <Field label="Event type" name="eventType" required maxLength={100} />
          ) : (
            action === 'Add endpoint' && (
              <>
                <Field label="Endpoint URL" name="url" type="url" required maxLength={2048} placeholder="https://" />
                <Field label="Description" name="description" required maxLength={1024} />
              </>
            )
          )}
          {action === 'Invite member' && (
            <>
              <label className="field">
                Invite by
                <select value={byId ? 'id' : 'email'} onChange={e => { setById(e.target.value === 'id'); setError('') }}>
                  <option value="email">Email address</option>
                  <option value="id">User ID</option>
                </select>
              </label>
              {byId ? <Field key="id" label="Registered user ID" name="inviteeId" autoComplete="off" required /> :
                <Field key="email" label="Registered user email" name="email" type="email" maxLength={100} required />}
              <label className="field">
                Project role
                <select name="role" defaultValue="ReadOnly">
                  {assignableRoles(project.role).map(role => <option value={role} key={role}>{roleLabel(role)}</option>)}
                </select>
              </label>
            </>
          )}
          <Button type="submit" variant="primary" busy={busy}>
            {subscription ? 'Add subscription' : action}
          </Button>
          {subscription && (
            <Button disabled={busy} onClick={close}>
              Finish later
            </Button>
          )}
        </form>
      )}
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </Modal>
  )
}
