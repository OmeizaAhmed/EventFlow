import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Activity, ArrowUpRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { editSubscription, removeSubscription } from '../api/endpoints'
import { endpointName, listSubscriptions, projectBase, subscribe } from '../api/overview'
import type { Endpoint, Subscription } from '../api/overview'
import { Button, Field } from './Controls'
import { CopyButton } from './Activity'
import { Modal } from './Overlay'
import { useApiError } from './useApiError'
import { useEndpointResource } from './useEndpointResource'

type Props = { projectId: string; endpoint: Endpoint }
type Selection = { action: 'edit' | 'remove'; item: Subscription }

function DeliveryLink({ projectId, endpoint }: Props) {
  const search = new URLSearchParams({ endpointId: endpoint.endpointId })
  return <Link to={projectBase(projectId) + '/deliveries?' + search}>View deliveries <ArrowUpRight /></Link>
}

function SubscriptionList({ data, error, retry, select }: {
  data?: Subscription[]; error?: string; retry: () => void; select?: (item: Selection) => void
}) {
  if (error) return <p role="alert" className="error-text">{error} <Button onClick={retry}>Try again</Button></p>
  if (!data) return <p role="status">Loading subscriptions…</p>
  if (!data.length) return <p className="muted">No subscriptions yet.</p>
  return <ul className="endpoint-topics" aria-label="Subscribed event types">
    {data.map(item => <li key={item.subscriptionId}>
      <span><Activity /><code>{item.eventType}</code></span>
      {select && <>
        <button type="button" className="icon-button" aria-label={'Edit ' + item.eventType}
          onClick={() => select({ action: 'edit', item })}><Pencil /></button>
        <button type="button" className="icon-button error-text" aria-label={'Remove ' + item.eventType}
          onClick={() => select({ action: 'remove', item })}><Trash2 /></button>
      </>}
    </li>)}
  </ul>
}

function ManageSubscriptions({ projectId, endpoint, close, resource, editor }: Props & {
  editor?: { initial: Selection | null; onSuccess: (text: string) => void }
  close: () => void; resource: ReturnType<typeof useEndpointResource<Subscription[]>>
}) {
  const [selection, setSelection] = useState<Selection | null>(editor?.initial ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const describeError = useApiError()
  const { endpointId, isActive } = endpoint
  const removing = selection?.action === 'remove'
  function select(next: Selection | null) {
    setSelection(next)
    setError('')
    setNotice('')
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !resource.data) return
    const form = event.currentTarget
    const type = String(new FormData(form).get('eventType') ?? '').trim().toLowerCase()
    if (!removing) {
      if (!type) return setError('Enter an event type.')
      if (resource.data.some(s => s.eventType === type && s.subscriptionId !== selection?.item.subscriptionId))
        return setError('This endpoint already subscribes to that event type.')
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (removing) await removeSubscription(projectId, endpointId, selection.item.subscriptionId)
      else if (selection) await editSubscription(projectId, endpointId, selection.item.subscriptionId, type)
      else await subscribe(projectId, endpointId, type)
      form.reset()
      setSelection(null)
      const success = removing ? 'Subscription removed.' : selection ? 'Subscription updated.' : 'Subscription added.'
      if (editor) {
        editor.onSuccess(success)
        close()
      } else setNotice(success)
      resource.retry()
    } catch (problem) {
      setError(describeError(problem))
    } finally {
      setBusy(false)
    }
  }
  const title = removing ? 'Remove subscription' : selection ? 'Edit subscription' : 'Add subscription'
  return <Modal title={editor ? title : 'Manage subscriptions'} onClose={() => { if (!busy) close() }}>
    <div className="endpoint-summary"><strong>{endpointName(endpoint)}</strong><code>{endpoint.url}</code></div>
    {editor && selection && <code>{selection.item.subscriptionId}</code>}
    {!editor && !selection && <SubscriptionList {...resource} select={busy ? undefined : select} />}
    {resource.data && (isActive || selection) && <form className="form-stack" key={selection?.item.subscriptionId ?? 'add'} onSubmit={submit}>
      {removing ? <p>Remove the subscription to <code>{selection.item.eventType}</code> from this endpoint?</p> :
        <Field name="eventType" label="Event type" required maxLength={100} placeholder="order.created"
          readOnly={busy} defaultValue={selection?.item.eventType} autoComplete="off" />}
      <div className="actions">
        <Button disabled={busy} onClick={() => selection && !editor ? select(null) : close()}>{selection || editor ? 'Cancel' : 'Done'}</Button>
        <Button type="submit" busy={busy} variant={removing ? 'danger' : 'primary'}>
          {removing ? 'Remove subscription' : selection ? 'Save changes' : 'Add subscription'}
        </Button>
      </div>
    </form>}
    {!isActive && !selection && <p>Activate the endpoint to add subscriptions.</p>}
    {error && <p role="alert" className="error-text">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </Modal>
}

export function EndpointSubscriptions(props: Props) {
  const resource = useEndpointResource(props.projectId, props.endpoint, listSubscriptions)
  const [managing, setManaging] = useState(false)
  return <div className="endpoint-subscriptions">
    <div>
      <h3>Subscriptions {resource.data && <span className="event-count">{resource.data.length}</span>}</h3>
      <SubscriptionList {...resource} />
    </div>
    <div className="endpoint-shortcuts">
      <DeliveryLink {...props} />
      <button type="button" aria-haspopup="dialog" onClick={() => setManaging(true)}>
        Manage subscriptions <ArrowUpRight />
      </button>
    </div>
    {managing && <ManageSubscriptions {...props} resource={resource} close={() => setManaging(false)} />}
  </div>
}

export function SubscriptionPreview(props: Props) {
  const resource = useEndpointResource(props.projectId, props.endpoint, listSubscriptions)
  const { state } = useLocation()
  const count = resource.data?.length
  return <section className="subscription-preview">
    <header>
      <h2>Subscriptions {count !== undefined && <span className="event-count">{count}</span>}</h2>
      <Link className="event-details-link" to="?tab=subscriptions" state={state}>Manage <ArrowUpRight /></Link>
    </header>
    <SubscriptionList {...resource} data={resource.data?.slice(0, 4)} />
    {count !== undefined && count > 4 && <Link to="?tab=subscriptions" state={state}>View all {count} subscriptions</Link>}
  </section>
}

export function SubscriptionHistory(props: Props) {
  const resource = useEndpointResource(props.projectId, props.endpoint, listSubscriptions)
  const { data } = resource
  const [selection, setSelection] = useState<Selection | null | undefined>()
  const [notice, setNotice] = useState('')
  function open(next: Selection | null) {
    setNotice('')
    setSelection(next)
  }
  const active = props.endpoint.isActive
  return <section className="activity-panel subscription-history">
    <header>
      <h2>Subscriptions {data && <span className="event-count">{data.length}</span>}</h2>
      <Button variant="primary" onClick={() => open(null)} disabled={!data || !active} aria-haspopup="dialog">
        <Plus />Add subscription
      </Button>
    </header>
    {notice && <p role="status" className="subscription-success">{notice}</p>}
    {!active && <p className="muted">Activate the endpoint to add subscriptions.</p>}
    {!data?.length ? <SubscriptionList {...resource} /> :
      <ul>{data.map(item => <li key={item.subscriptionId}>
        <div>
          <strong><Activity /><code>{item.eventType}</code></strong>
          <div className="subscription-id">
            <code>{item.subscriptionId}</code>
            <CopyButton label={'Copy subscription ID for ' + item.eventType} value={item.subscriptionId}
              success="Subscription ID copied" />
          </div>
        </div>
        <time dateTime={item.createdAt}>Created {new Date(item.createdAt).toLocaleString('en-US', {
          dateStyle: 'medium', timeStyle: 'short',
        })}</time>
        <div className="subscription-actions">
          <button type="button" className="icon-button" aria-label={'Edit ' + item.eventType}
            onClick={() => open({ action: 'edit', item })}><Pencil /></button>
          <button type="button" className="icon-button error-text" aria-label={'Remove ' + item.eventType}
            onClick={() => open({ action: 'remove', item })}><Trash2 /></button>
        </div>
      </li>)}</ul>}
    {selection !== undefined && <ManageSubscriptions {...props} editor={{ initial: selection, onSuccess: setNotice }}
      resource={resource} close={() => setSelection(undefined)} />}
  </section>
}
