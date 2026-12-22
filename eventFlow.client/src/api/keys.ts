import { authorized, authorizedNoContent, jsonPost } from './client'
import { projectBase } from './overview'

export type ApiKey = {
  apiKeyId: string
  projectId: string
  keyPrefix: string
  isLive: boolean
  createdAt: string
  revokedAt: string | null
  isRevoked: boolean
}

const keysPath = (id: string) => projectBase(id) + '/apikeys'
const keyPath = (id: string, keyId: string) => keysPath(id) + '/' + encodeURIComponent(keyId)

export const listKeys = (id: string, signal: AbortSignal) =>
  authorized<ApiKey[]>(keysPath(id), { signal, cache: 'no-store' })

export const getKey = (id: string, keyId: string, signal: AbortSignal) =>
  authorized<ApiKey>(keyPath(id, keyId), { signal, cache: 'no-store' })

// Only the one-time display needs the creation response. Never send it through a route loader.
export async function issueKey(id: string, isLive: boolean, replaceId?: string) {
  const path = replaceId ? keyPath(id, replaceId) + '/rotate' : keysPath(id)
  const { plainTextKey } = await authorized<{ plainTextKey: string }>(path, {
    ...jsonPost({ isLive }), cache: 'no-store',
  })
  return plainTextKey
}

export const revokeKey = (id: string, keyId: string) =>
  authorizedNoContent(keyPath(id, keyId) + '/revoke', { method: 'POST' })

export async function hasLiveKey(id: string, signal: AbortSignal) {
  return (await listKeys(id, signal)).some(key => key.isLive && !key.isRevoked)
}
