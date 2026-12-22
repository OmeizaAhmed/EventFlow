import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import type { Project } from '../api/client'
import { revokeInvitation, updateMembership } from '../api/members'
import type { Member } from '../api/members'
import type { MemberChange } from '../member-directory'
import { actionLabels, assignableRoles, isPending, memberName } from '../member-directory'
import { roleLabel } from '../project-directory'
import { message } from '../routes'
import { CopyButton } from './Activity'
import { Button } from './Controls'
import { StatusBadge } from './Feedback'
import { Drawer, Modal } from './Overlay'
import { useToast } from './toast-context'

const permissions: Record<string, string> = {
  ReadOnly: 'View project activity, endpoints and members.',
  Developer: 'View project activity, endpoints and members, replay eligible deliveries and rename the project.',
  Admin: 'All Developer permissions, plus manage endpoints, subscriptions, API keys, project status and regular members.',
  Owner: 'All Admin permissions, plus manage admins and transfer ownership.',
}

function Identifier({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd><code>{value}</code>
    <CopyButton label={'Copy ' + label} value={value} success={label + ' copied'} />
  </dd></div>
}

const timestamp = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'long' })

export function MemberDetails({ member, close }: { member: Member; close: () => void }) {
  return <Drawer title="Member details" onClose={close}>
    <h2>{memberName(member)}</h2>
    <dl className="member-metadata">
      <div><dt>Status</dt><dd><StatusBadge status={member.isActive ? 'Active' : 'Inactive'} /></dd></div>
      <div><dt>Project role</dt><dd>{roleLabel(member.role)}</dd>
        <dd className="muted">{member.isActive ? permissions[member.role] : 'Project access is suspended.'}</dd></div>
      <Identifier label="User ID" value={member.userId} />
      <Identifier label="Membership ID" value={member.projectMembershipId} />
      <div><dt>Joined</dt><dd>{timestamp.format(new Date(member.createdAt))}</dd></div>
      <div><dt>Last updated</dt><dd>{timestamp.format(new Date(member.updatedAt))}</dd></div>
    </dl>
  </Drawer>
}

export function MemberDialog({ change, project, now, close, refresh }: {
  change: MemberChange; project: Project; now: number; close: () => void; refresh: () => void
}) {
  const { kind } = change
  const [role, setRole] = useState(kind === 'role' ? change.member.role : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const notify = useToast()
  const expired = kind === 'revoke' && !isPending(change.invitation, now)
  const unchanged = kind === 'role' && role === change.member.role
  const danger = kind === 'revoke' || kind === 'transfer-ownership' || kind === 'deactivate'
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || unchanged || expired) return
    setError('')
    setBusy(true)
    try {
      if (kind === 'revoke') {
        await revokeInvitation(project.projectId, change.invitation.invitationId)
        notify('Invitation revoked')
      } else {
        await updateMembership(project.projectId, change.member.projectMembershipId, kind === 'role' ? { role } : kind)
        notify({ role: 'Role updated', activate: 'Member reactivated', deactivate: 'Member deactivated',
          'transfer-ownership': 'Ownership transferred' }[kind])
      }
      close()
      refresh()
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) {
        void navigate('/login?returnTo=' + encodeURIComponent(location.pathname + location.search))
      } else setError(message(problem))
    } finally {
      setBusy(false)
    }
  }

  return <Modal title={actionLabels[kind]} onClose={close} locked={busy}>
    <form className="form-stack" onSubmit={submit}>
      {kind === 'revoke' ? <>
        <p>This invitation to <strong>{project.name}</strong> will no longer work.</p>
        <dl className="member-metadata">
          <Identifier label="Invitee ID" value={change.invitation.inviteeUserId} />
          <Identifier label="Invitation ID" value={change.invitation.invitationId} />
          <div><dt>Role</dt><dd>{roleLabel(change.invitation.role)}</dd></div>
        </dl>
      </> : <>
        <p><strong>{memberName(change.member)}</strong> · {project.name}
          <br /><code className="muted">{change.member.userId}</code></p>
        {kind === 'role' && <>
          <p><strong>Current role · {roleLabel(change.member.role)}</strong><br />{permissions[change.member.role]}</p>
          <label className="field">New role
            <select value={role} disabled={busy} onChange={e => { setRole(e.target.value); setError('') }}>
              {assignableRoles(project.role).map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}
            </select>
          </label>
          <p aria-live="polite">{!unchanged && <><strong>Proposed permissions</strong><br />{permissions[role]}</>}</p>
        </>}
        {kind === 'transfer-ownership' && <p>This member will become the project owner. You will become an Admin.
          Only the new owner can manage admins or transfer ownership again.</p>}
        {kind === 'deactivate' && <p>This member will lose project access immediately. Their membership history
          will be preserved and you can reactivate them later.</p>}
        {kind === 'activate' && <p>This will restore {roleLabel(change.member.role)} access. {permissions[change.member.role]}</p>}
      </>}
      {(expired || error) && <p className="error-text" role="alert">{expired ? 'This invitation has expired.' : error}</p>}
      <div className="actions">
        <Button onClick={close} disabled={busy}>Cancel</Button>
        <Button type="submit" busy={busy} disabled={expired || unchanged} variant={danger ? 'danger' : 'primary'}>
          {actionLabels[kind]}
        </Button>
      </div>
    </form>
  </Modal>
}
