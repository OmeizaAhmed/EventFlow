import type { Member, ProjectInvitation } from './api/members'
import { canManageSetup } from './overview-model.ts'
import { roles, statuses } from './project-directory.ts'

export const actionLabels = {
  role: 'Change role',
  activate: 'Reactivate member',
  deactivate: 'Deactivate member',
  'transfer-ownership': 'Transfer ownership',
  revoke: 'Revoke invitation',
}

export type MemberChange =
  | { kind: Exclude<keyof typeof actionLabels, 'revoke'>; member: Member }
  | { kind: 'revoke'; invitation: ProjectInvitation }

export function memberName(member: Member) {
  return [member.firstName?.trim(), member.lastName?.trim()].filter(Boolean).join(' ') || member.userId
}

export function assignableRoles(role: string | null) {
  if (!canManageSetup(role)) return []
  return role === 'Owner' ? ['ReadOnly', 'Developer', 'Admin'] : ['ReadOnly', 'Developer']
}

export function memberActions(role: string | null, userId: string, member: Member) {
  if (member.userId === userId || !assignableRoles(role).includes(member.role)) return []
  if (!member.isActive) return ['activate'] as const
  if (member.role === 'Admin') return ['role', 'transfer-ownership', 'deactivate'] as const
  return ['role', 'deactivate'] as const
}

export function isPending(item: ProjectInvitation, now: number) {
  return item.status === 'Pending' && Date.parse(item.expiresAt) > now
}

export function expiryHint(expiresAt: string, now: number) {
  const day = new Date(now)
  const expires = new Date(expiresAt).toDateString()
  if (expires === day.toDateString()) return 'Expires today'
  day.setDate(day.getDate() + 1)
  return expires === day.toDateString() ? 'Expires tomorrow' : ''
}

export function invitationExpiry(expiresAt: string, now: number) {
  if (Date.parse(expiresAt) <= now) return 'Expired'
  const end = new Date(expiresAt)
  const start = new Date(now)
  const calendarDay = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  const days = (calendarDay(end) - calendarDay(start)) / 86_400_000
  return expiryHint(expiresAt, now) || 'Expires in ' + days + ' days'
}

export function memberDirectory(members: Member[], invitations: ProjectInvitation[], pending: boolean,
  query: string, params: URLSearchParams) {
  const term = query.trim().toLowerCase()
  const options = roles.filter(role => !pending || role !== 'Owner')
  const role = options.find(value => value === params.get('role')) ?? ''
  const status = pending ? 'All' : statuses.find(value => value === params.get('status')) ?? 'All'
  const ascending = params.get('sort') !== 'desc'
  const matches = (value: string) => value.toLowerCase().includes(term)
  const compare = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) * (ascending ? 1 : -1)
  const roster = pending ? [] : members.filter(m =>
    (!role || m.role === role) && (status === 'All' || m.isActive === (status === 'Active')) &&
    (matches(memberName(m)) || matches(m.userId)),
  ).sort((a, b) => compare(a.createdAt, b.createdAt))
  const invites = pending ? invitations.filter(i =>
    (!role || i.role === role) && (matches(i.inviteeUserId) || matches(i.invitationId)),
  ).sort((a, b) => compare(a.expiresAt, b.expiresAt)) : []
  return { options, role, status, ascending, roster, invites }
}
