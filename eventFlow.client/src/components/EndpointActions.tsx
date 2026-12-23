import { useState } from 'react'
import type { FormEvent } from 'react'
import { Pencil, Power, Trash2 } from 'lucide-react'
import { endpointName, listDeliveries } from '../api/overview'
import type { Endpoint } from '../api/overview'
import { deleteEndpoint, editEndpoint, setEndpointActive } from '../api/endpoints'
import { endpointUrlError } from '../endpoint-directory'
import { Button, Field } from './Controls'
import { RowActions } from './RowActions'
import { Modal } from './Overlay'
import { useToast } from './toast-context'
import { useApiError } from './useApiError'
import { useEndpointResource } from './useEndpointResource'

export type EndpointAction = 'Edit' | 'Activate' | 'Deactivate' | 'Delete'
type Props = { projectId: string; endpoint: Endpoint; refresh: (action: EndpointAction) => void }

async function deliveryCount(projectId: string, endpointId: string, signal: AbortSignal) {
  const deliveries = await listDeliveries(projectId, signal, { endpointId, pageSize: '1' })
  return deliveries.totalCount
}

function ConfirmDelete({ projectId, endpoint, close, onDelete, onDeactivate, busy }: Omit<Props, 'refresh'> & {
  close: () => void; onDelete: () => void; onDeactivate: () => void; busy: boolean
}) {
  const { data, error, retry } = useEndpointResource(projectId, endpoint, deliveryCount)
  if (error) return <p role="alert">{error} <Button onClick={retry}>Try again</Button></p>
  if (data === undefined) return <p role="status">Checking delivery history…</p>
  if (data > 0) return <>
    <p>This endpoint has delivery history and cannot be deleted.{endpoint.isActive &&
      ' You can deactivate it to stop new deliveries.'}</p>
    <div className="actions">
      <Button onClick={close}>Close</Button>
      {endpoint.isActive && <Button onClick={onDeactivate}>Deactivate instead</Button>}
    </div>
  </>
  return <>
    <p>This permanently deletes the endpoint and its subscriptions. This cannot be undone.</p>
    <div className="actions">
      <Button disabled={busy} onClick={close}>Cancel</Button>
      <Button variant="danger" busy={busy} onClick={onDelete}>Delete endpoint</Button>
    </div>
  </>
}

export function EndpointActionDialog({ projectId, endpoint, refresh, action, close, deactivate }: Props & {
  action: EndpointAction; close: () => void; deactivate: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const describeError = useApiError()
  const notify = useToast()
  const { endpointId, url, description } = endpoint
  const editing = action === 'Edit'
  const title = action + ' endpoint'
  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      if (editing) {
        if (!event) return
        const form = new FormData(event.currentTarget)
        const nextUrl = String(form.get('url')).trim()
        const nextDescription = String(form.get('description')).trim()
        const invalid = endpointUrlError(nextUrl)
        if (invalid || !nextDescription) return setError(invalid ?? 'Enter a description.')
        await editEndpoint(projectId, endpointId, nextUrl, nextDescription)
      } else if (action === 'Delete') {
        await deleteEndpoint(projectId, endpointId)
      } else {
        await setEndpointActive(projectId, endpointId, action === 'Activate')
      }
      notify({ Edit: 'Endpoint updated', Delete: 'Endpoint deleted', Activate: 'Endpoint activated',
        Deactivate: 'Endpoint deactivated' }[action])
      close()
      refresh(action)
    } catch (problem) {
      setError(describeError(problem))
    } finally {
      setBusy(false)
    }
  }
  return <Modal title={title} onClose={() => { if (!busy) close() }}>
    {!editing && <div className="endpoint-summary"><strong>{endpointName(endpoint)}</strong><code>{url}</code></div>}
    {action === 'Delete' ? <ConfirmDelete projectId={projectId} endpoint={endpoint}
      close={close} busy={busy} onDelete={() => void submit()} onDeactivate={deactivate} /> :
      <form className="form-stack" onSubmit={submit}>
        {editing ? <>
          <Field type="url" label="Endpoint URL" name="url" required readOnly={busy} defaultValue={url} maxLength={2048} />
          <Field label="Description" name="description" required readOnly={busy} defaultValue={description} maxLength={1024} />
        </> : <p>{action === 'Deactivate'
          ? 'New events will no longer be sent here. Existing subscriptions will be kept.'
          : 'New events matching this endpoint’s subscriptions will be sent here.'}</p>}
        <div className="actions">
          <Button onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" variant={action === 'Deactivate' ? 'danger' : 'primary'} busy={busy}>
            {editing ? 'Save changes' : title}
          </Button>
        </div>
      </form>}
    {error && <p role="alert" className="error-text">{error}</p>}
  </Modal>
}

export function EndpointActions(props: Props) {
  const { endpoint } = props
  const [action, setAction] = useState<EndpointAction | null>(null)
  const toggle = endpoint.isActive ? 'Deactivate' : 'Activate'
  return <>
    <RowActions name={endpointName(endpoint)} actions={[
      { label: 'Edit', icon: <Pencil />, run: () => setAction('Edit') },
      { label: toggle, icon: <Power />, run: () => setAction(toggle) },
      { label: 'Delete', icon: <Trash2 />, danger: true, run: () => setAction('Delete') },
    ]} />
    {action && <EndpointActionDialog {...props} key={action} action={action}
      close={() => setAction(null)} deactivate={() => setAction('Deactivate')} />}
  </>
}
