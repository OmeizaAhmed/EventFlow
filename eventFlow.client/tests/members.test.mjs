import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assignableRoles, expiryHint, invitationExpiry, isPending, memberActions, memberDirectory, memberName,
} from '../src/member-directory.ts'

const dev = {
  userId: 'a01b', firstName: ' Fatima ', lastName: 'Ali', role: 'Developer', isActive: true,
  createdAt: '2026-12-02T12:00:00Z',
}
const admin = { ...dev, userId: '8acf', firstName: 'Amara', lastName: 'Okafor', role: 'Admin', createdAt: '2026-11-08T12:00:00Z' }
const inactive = { ...dev, userId: '1ff2', isActive: false, firstName: null, lastName: null }
const roster = [dev, admin, inactive]
const invitation = {
  invitationId: 'dc20', inviteeUserId: '847b', status: 'Pending', role: 'Admin', expiresAt: '2026-12-28T14:00:00Z',
}
const earlier = { ...invitation, role: 'Developer', invitationId: '405f', expiresAt: '2026-12-23T11:00:00Z' }

test('incoming invitations use calendar days and stop being actionable at expiry', () => {
  const now = new Date(2026, 11, 24, 23, 30).getTime()
  const expires = (day, hour) => new Date(2026, 11, day, hour).toISOString()
  assert.equal(invitationExpiry(new Date(now).toISOString(), now), 'Expired')
  assert.equal(invitationExpiry(new Date(now + 1).toISOString(), now), 'Expires today')
  assert.equal(invitationExpiry(expires(25, 1), now), 'Expires tomorrow')
  assert.equal(invitationExpiry(expires(29, 1), now), 'Expires in 5 days')
  assert.equal(isPending({ ...invitation, status: 'Declined' }, now), false)
})
const search = (query, filters = '', pending = false) =>
  memberDirectory(roster, [invitation, earlier], pending, query, new URLSearchParams(filters))

test('roster combines name or ID search, role and status without mutating source order', () => {
  assert.deepEqual(search('').roster, [admin, dev, inactive])
  assert.deepEqual(search('  FATIMA alI  ').roster, [dev])
  assert.deepEqual(search('8AC').roster, [admin])
  assert.deepEqual(search('', 'role=Developer&status=Inactive').roster, [inactive])
  assert.deepEqual(search('', 'status=Active&sort=desc').roster, [dev, admin])
  assert.deepEqual(roster, [dev, admin, inactive])
  assert.equal(memberName(inactive), inactive.userId)
})

test('invitations match both IDs, exclude owner role and sort by expiration', () => {
  assert.deepEqual(search('847B', '', true).invites, [earlier, invitation])
  assert.deepEqual(search('Dc2', '', true).invites, [invitation])
  assert.deepEqual(search('', 'role=Admin', true).invites, [invitation])
  assert.deepEqual(search('', 'sort=desc', true).invites, [invitation, earlier])
  assert.equal(search('', '', true).options.includes('Owner'), false)
})

test('regular members cannot invite, assign roles or modify memberships', () => {
  for (const role of ['ReadOnly', 'Developer', null, 'unknown']) {
    assert.deepEqual(assignableRoles(role), [])
    for (const member of roster) assert.deepEqual(memberActions(role, 'me', member), [])
  }
})

test('only the owner manages admins or can transfer ownership to an active admin', () => {
  assert.deepEqual(assignableRoles('Admin'), ['ReadOnly', 'Developer'])
  assert.deepEqual(assignableRoles('Owner'), ['ReadOnly', 'Developer', 'Admin'])
  assert.deepEqual(memberActions('Admin', 'me', admin), [])
  assert.deepEqual(memberActions('Owner', 'me', admin), ['role', 'transfer-ownership', 'deactivate'])
  assert.deepEqual(memberActions('Owner', 'me', { ...admin, isActive: false }), ['activate'])
  for (const role of ['Owner', 'Admin']) {
    assert.deepEqual(memberActions(role, 'me', dev), ['role', 'deactivate'])
    assert.deepEqual(memberActions(role, 'me', inactive), ['activate'])
    assert.deepEqual(memberActions(role, dev.userId, dev), [])
    assert.deepEqual(memberActions(role, 'me', { ...dev, role: 'Owner' }), [])
  }
})

test('an invitation stops being actionable at its exact expiry or when revoked or accepted', () => {
  const expiry = Date.parse(invitation.expiresAt)
  assert.equal(isPending(invitation, expiry - 1), true)
  assert.equal(isPending(invitation, expiry), false)
  for (const status of ['Accepted', 'Revoked', 'Expired']) {
    assert.equal(isPending({ ...invitation, status }, expiry - 1), false)
  }
})

test('expiry hints use local calendar boundaries across years', () => {
  const expires = new Date(2027, 0, 1, 14).toISOString()
  assert.equal(expiryHint(expires, new Date(2026, 11, 30, 23).getTime()), '')
  assert.equal(expiryHint(expires, new Date(2026, 11, 31, 1).getTime()), 'Expires tomorrow')
  assert.equal(expiryHint(expires, new Date(2027, 0, 1, 1).getTime()), 'Expires today')
})
