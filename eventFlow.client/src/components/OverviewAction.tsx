import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import type { Project } from '../api/client'
import type { Endpoint } from '../api/overview'
import { createEndpoint, generateKey, invite, publish, subscribe } from '../api/overview'
import { message } from '../routes'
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
  const [accepted, setAccepted] = useState(false)
  const submission = useRef({ type: '', raw: '', key: crypto.randomUUID() })
  const notify = useToast()
  const navigate = useNavigate()
  const subscription = action === 'Subscribe endpoint' || (action === 'Add endpoint' && !!endpoint)
  const title = secret
    ? endpoint
      ? 'Save signing secret'
      : 'Save API key'
    : subscription
      ? 'Subscribe endpoint'
      : action
  function close() {
    if (!busy && !secret) onClose()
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
      } else if (subscription) {
        await subscribe(project.projectId, endpoint || field('endpointId'), field('eventType'))
        notify('Endpoint subscribed')
        onClose()
      } else if (action === 'Add endpoint') {
        const created = await createEndpoint(project.projectId, field('url'), field('description'))
        setEndpoint(created.endpointId)
        setSecret(created.signingSecret)
      } else if (action === 'Generate API key') {
        setSecret((await generateKey(project.projectId)).plainTextKey)
      } else {
        await invite(project.projectId, field('email'), field('role'))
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
    <Modal title={title} onClose={close}>
      {secret ? (
        <>
          <p>Save this credential now. You can only view it once.</p>
          <code className="secret">{secret}</code>
          <Button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(secret)
                notify('Copied')
              } catch {
                setError('Copy unavailable. Select and copy the credential.')
              }
            }}
          >
            Copy
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setSecret('')
              setError('')
              if (!endpoint) onClose()
            }}
          >
            I have saved it
          </Button>
        </>
      ) : accepted ? (
        <>
          <p role="status">Event accepted for processing.</p>
          <Button
            onClick={() => {
              refresh?.()
              onClose()
            }}
          >
            Refresh event history
          </Button>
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
                <Field label="Endpoint URL" name="url" type="url" required />
                <Field label="Description" name="description" required />
              </>
            )
          )}
          {action === 'Generate API key' && (
            <p>Generate a live key for {project.name}. Save the key when it appears.</p>
          )}
          {action === 'Invite member' && (
            <>
              <Field label="Registered user email" name="email" type="email" required />
              <label className="field">
                Project role
                <select name="role" defaultValue="ReadOnly">
                  <option>ReadOnly</option>
                  <option>Developer</option>
                  {project.role === 'Owner' && <option>Admin</option>}
                </select>
              </label>
            </>
          )}
          <Button type="submit" variant="primary" busy={busy}>
            {subscription ? 'Add subscription' : action}
          </Button>
          {subscription && (
            <Button disabled={busy} onClick={onClose}>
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
