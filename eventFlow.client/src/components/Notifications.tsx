import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, Check, Clock } from 'lucide-react'
import { acceptInvitation } from '../api/client'
import { declineInvitation } from '../api/members'
import type { IncomingInvitation } from '../api/members'
import { projectBase } from '../api/overview'
import { invitationExpiry } from '../member-directory'
import { Button } from './Controls'
import { Skeleton } from './Feedback'
import { Drawer, Modal } from './Overlay'
import { ProjectRole } from './ProjectRole'
import { ProjectTile } from './ProjectTile'
import { useToast } from './toast-context'
import { useApiError } from './useApiError'
import { useIncomingInvitations } from './useIncomingInvitations'
import '../notifications.css'

export function Notifications() {
  const inbox = useIncomingInvitations()
  const [open, setOpen] = useState(false)
  const count = inbox.pending?.length ?? 0
  const label = count ? 'Notifications, ' + count + ' pending invitation' + (count === 1 ? '' : 's') : 'Notifications'
  return <>
    <button type="button" className="icon-button notification-bell" aria-label={label} title={label}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => { setOpen(true); void inbox.refresh() }}>
      <Bell aria-hidden="true" />
      {count > 0 && <span aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </button>
    {open && <NotificationDrawer inbox={inbox} onClose={() => setOpen(false)} />}
  </>
}

type DrawerProps = { inbox: ReturnType<typeof useIncomingInvitations>; onClose: () => void }

function NotificationDrawer({ inbox, onClose }: DrawerProps) {
  const { pending, now, error, refresh, resolve } = inbox
  const [closing, setClosing] = useState(false)
  const [confirm, setConfirm] = useState<IncomingInvitation>()
  const [busy, setBusy] = useState('')
  const [failure, setFailure] = useState('')
  const [success, setSuccess] = useState('')
  const mutation = useRef<AbortController | null>(null)
  const describeError = useApiError()
  const navigate = useNavigate()
  const notify = useToast()
  useEffect(() => () => mutation.current?.abort(), [])

  async function decide(item: IncomingInvitation, decision: 'accept' | 'decline') {
    if (mutation.current || closing) return
    const controller = new AbortController()
    mutation.current = controller
    const { signal } = controller
    setBusy(item.invitationId)
    setFailure('')
    setSuccess('')
    try {
      if (decision === 'decline') {
        await declineInvitation(item.invitationId, signal)
        if (signal.aborted) return
        setConfirm(undefined)
        setSuccess('Invitation to ' + item.projectName + ' declined.')
      } else {
        const member = await acceptInvitation(item.invitationId, signal)
        if (signal.aborted) return
        notify('You joined ' + item.projectName)
        setClosing(true)
        void navigate(projectBase(member.projectId))
      }
      resolve(item.invitationId)
    } catch (problem) {
      if (signal.aborted) return
      setConfirm(undefined)
      setFailure(describeError(problem))
      void refresh()
    } finally {
      mutation.current = null
      if (!signal.aborted) setBusy('')
    }
  }

  return <>
    <Drawer title="Notifications" titleIcon={<Bell aria-hidden="true" />} className="notification-drawer"
      locked={!!busy} onClose={() => setClosing(true)} onExitComplete={closing ? onClose : undefined}>
      <section aria-label="Project invitations">
        <h3>Project invitations{!!pending?.length && <span>{pending.length}</span>}</h3>
        {error && <div className="inbox-feedback">
          <p role="alert" className="error-text">{error}</p>
          <Button onClick={() => void refresh()}>Try again</Button>
        </div>}
        {failure && <p className="inbox-feedback error-text" role="alert">{failure}</p>}
        {success && <p className="inbox-feedback" role="status"><Check aria-hidden="true" />{success}</p>}
        {!pending && !error && <Skeleton label="Loading project invitations" />}
        {pending?.length === 0 && !error && <p className="inbox-feedback muted">No pending invitations.</p>}
        <ul>{pending?.map(item => {
          const accepting = busy === item.invitationId && !confirm
          return <li key={item.invitationId}>
            <div className="invitation-project">
              <ProjectTile id={item.projectId} />
              <div><h4>{item.projectName}</h4><p className="muted">{item.inviterName} invited you to join</p></div>
            </div>
            <div className="invitation-details">
              <span><ProjectRole role={item.role} /></span>
              <time dateTime={item.expiresAt} title={new Date(item.expiresAt).toLocaleString()}>
                <Clock aria-hidden="true" />{invitationExpiry(item.expiresAt, now)}
              </time>
            </div>
            <div className="invitation-actions">
              <Button variant="primary" disabled={!!busy} busy={accepting} aria-label={'Accept invitation to ' + item.projectName}
                onClick={() => void decide(item, 'accept')}>
                {!accepting && <Check aria-hidden="true" />}Accept invitation
              </Button>
              <Button disabled={!!busy} aria-haspopup="dialog" aria-label={'Decline invitation to ' + item.projectName}
                onClick={() => setConfirm(item)}>Decline</Button>
            </div>
          </li>
        })}</ul>
      </section>
    </Drawer>
    {confirm && <Modal title="Decline invitation?" locked={!!busy} onClose={() => setConfirm(undefined)}>
      <p>If you decline the invitation to <strong>{confirm.projectName}</strong>, you’ll need a new invitation to join.</p>
      <div className="actions">
        <Button disabled={!!busy} onClick={() => setConfirm(undefined)}>Cancel</Button>
        <Button variant="danger" busy={!!busy} onClick={() => void decide(confirm, 'decline')}>Decline invitation</Button>
      </div>
    </Modal>}
  </>
}
