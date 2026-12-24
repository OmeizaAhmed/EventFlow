import { authorized, authorizedNoContent, jsonPost } from './client'
import type { Invitation } from './client'
import { projectBase } from './overview'

export type Member = {
  projectMembershipId: string
  userId: string
  projectId: string
  firstName: string | null
  lastName: string | null
  role: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type ProjectInvitation = Invitation & {
  invitationId: string
  inviteeUserId: string
  inviterUserId: string
  createdAt: string
}

export type IncomingInvitation = Omit<Invitation, 'status' | 'canAccept'> & {
  invitationId: string
  inviterName: string
  createdAt: string
}

export const incomingInvitations = (signal: AbortSignal) =>
  authorized<{ pendingCount: number; invitations: IncomingInvitation[] }>('/project-invitations/incoming', { signal })

export const declineInvitation = (id: string, signal: AbortSignal) =>
  authorizedNoContent('/project-invitations/' + encodeURIComponent(id) + '/decline', { method: 'POST', signal })

export const listMembers = (id: string, signal: AbortSignal) =>
  authorized<{ projectId: string; members: Member[] }>(projectBase(id) + '/members', { signal })

export const listInvitations = (id: string, signal: AbortSignal) =>
  authorized<ProjectInvitation[]>(projectBase(id) + '/invitations', { signal })

export const invite = (id: string, recipient: { email: string } | { inviteeId: string }, role: string) =>
  authorized<ProjectInvitation>(projectBase(id) + '/members', jsonPost({ ...recipient, role }))

export const revokeInvitation = (id: string, invitationId: string) =>
  authorizedNoContent(projectBase(id) + '/invitations/' + encodeURIComponent(invitationId), { method: 'DELETE' })

export function updateMembership(id: string, membershipId: string,
  change: 'activate' | 'deactivate' | 'transfer-ownership' | { role: string }) {
  const path = projectBase(id) + '/members/' + encodeURIComponent(membershipId) + '/'
  return typeof change === 'string'
    ? authorized<Member>(path + change, { method: 'POST' })
    : authorized<Omit<Member, 'firstName' | 'lastName'>>(path + 'role', { ...jsonPost(change), method: 'PUT' })
}
