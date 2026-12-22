import {
  ArrowDown, ArrowUp, ArrowUpRight, Ban, Clock, Crown,
  ShieldCheck, UserCheck, UserRound, UserX,
} from 'lucide-react'
import type { Member, ProjectInvitation } from '../api/members'
import type { MemberChange } from '../member-directory'
import { actionLabels, assignableRoles, expiryHint, memberActions, memberName } from '../member-directory'
import { ProjectRole } from './ProjectRole'
import { CopyId } from './Activity'
import { StatusBadge } from './Feedback'
import { RowActions } from './RowActions'

const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' })
const fullDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'long' })

function DateCell({ value }: { value: string }) {
  const instant = new Date(value)
  return <time dateTime={value} title={fullDate.format(instant)}>{date.format(instant)}</time>
}

function Role({ role }: { role: string }) {
  return <span className="member-role"><ProjectRole role={role} /></span>
}

type TableProps = {
  role: string | null
  ascending: boolean
  sort: () => void
  change: (action: MemberChange) => void
}

function DateHeader({ label, ascending, sort }: Pick<TableProps, 'ascending' | 'sort'> & { label: string }) {
  return <th scope="col" aria-sort={ascending ? 'ascending' : 'descending'}>
    <button type="button" onClick={sort}>{label}{ascending ? <ArrowUp /> : <ArrowDown />}</button>
  </th>
}

const actionIcons = {
  role: <ShieldCheck />, 'transfer-ownership': <Crown />, activate: <UserCheck />, deactivate: <UserX />,
}

export function MemberTable({ members, role, userId, ascending, sort, details, change }: TableProps & {
  members: Member[]; userId: string; details: (member: Member) => void
}) {
  return <table className="member-table" aria-label="Project members">
    <thead><tr>
      <th scope="col">Member</th><th scope="col">Role</th><th scope="col">Status</th>
      <DateHeader label="Joined" ascending={ascending} sort={sort} />
      <th scope="col"><span className="sr-only">Actions</span></th>
    </tr></thead>
    <tbody>{members.map(member => {
      const name = memberName(member)
      const initials = [member.firstName, member.lastName].map(part => part?.trim()[0]).join('').toUpperCase()
      const actions = memberActions(role, userId, member)
      return <tr key={member.projectMembershipId}>
        <td><div className="member-identity">
          <span className="member-initials" aria-hidden="true">{initials || <UserRound />}</span>
          <strong>{name}</strong>{member.userId === userId && <span className="member-you">You</span>}
        </div></td>
        <td><Role role={member.role} /></td>
        <td><StatusBadge status={member.isActive ? 'Active' : 'Inactive'} /></td>
        <td><DateCell value={member.createdAt} /></td>
        <td><div className="member-actions">
          <button type="button" className="event-details-link" aria-label={'Details for ' + name}
            aria-haspopup="dialog" onClick={() => details(member)}>Details <ArrowUpRight /></button>
          {!!actions.length && <RowActions name={name} actions={actions.map(kind => ({
            label: actionLabels[kind], icon: actionIcons[kind], danger: kind === 'deactivate',
            run: () => change({ kind, member }),
          }))} />}
        </div></td>
      </tr>
    })}</tbody>
  </table>
}

export function InvitationTable({ invitations, now, role, ascending, sort, change }: TableProps & {
  invitations: ProjectInvitation[]; now: number
}) {
  return <table className="invitation-table" aria-label="Pending invitations">
    <thead><tr>
      <th scope="col">Invitee ID</th><th scope="col">Invitation ID</th>
      <th scope="col">Role</th><th scope="col">Status</th><th scope="col">Sent</th>
      <DateHeader label="Expires" ascending={ascending} sort={sort} />
      <th scope="col"><span className="sr-only">Actions</span></th>
    </tr></thead>
    <tbody>{invitations.map(invitation => {
      const hint = expiryHint(invitation.expiresAt, now)
      return <tr key={invitation.invitationId}>
        <td><span>Invitee ID</span><CopyId value={invitation.inviteeUserId} /></td>
        <td><span>Invitation ID</span><CopyId value={invitation.invitationId} /></td>
        <td><Role role={invitation.role} /></td>
        <td><StatusBadge status={invitation.status} /></td>
        <td><span>Sent</span><DateCell value={invitation.createdAt} /></td>
        <td><span>Expires</span><DateCell value={invitation.expiresAt} />
          {hint && <small className="expiry-hint"><Clock />{hint}</small>}
        </td>
        <td>{assignableRoles(role).includes(invitation.role) &&
          <button className="error-text" type="button" aria-haspopup="dialog"
            aria-label={'Revoke invitation ' + invitation.invitationId}
            onClick={() => change({ kind: 'revoke', invitation })}><Ban />Revoke</button>}</td>
      </tr>
    })}</tbody>
  </table>
}
