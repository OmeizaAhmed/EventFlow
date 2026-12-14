export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request(path: string, init?: RequestInit) {
  const response = await fetch('/api' + path, { credentials: 'same-origin', ...init })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiError(response.status, typeof body?.error === 'string' ? body.error : 'The request could not be completed.')
  }
  return response
}

let accessToken: string | null = null
let refreshRequest: Promise<string> | undefined

async function readToken(response: Response) {
  const body: { token: string } = await response.json()
  accessToken = body.token
  return body.token
}

function refresh() {
  // The API rotates the refresh cookie. Concurrent requests must share one renewal.
  refreshRequest ??= request('/auth/refresh', { method: 'POST' })
    .then(readToken).finally(() => { refreshRequest = undefined })
  return refreshRequest
}

export async function login(email: string, password: string) {
  await refreshRequest?.catch(() => {})
  await readToken(await request('/auth/login', jsonPost({ email, password })))
}

export async function register(fields: { email: string; password: string; firstName: string; lastName: string }) {
  await request('/auth/register', jsonPost(fields))
}

function jsonPost(value: object): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) }
}

export async function logout() {
  await refreshRequest?.catch(() => {})
  await request('/auth/logout', { method: 'POST' })
  accessToken = null
}

async function authorized<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = accessToken ?? await refresh()
  init.signal?.throwIfAborted()
  const send = (bearer: string) => request(path, { ...init, headers: { Authorization: 'Bearer ' + bearer } })
  try {
    return await (await send(token)).json()
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
    init.signal?.throwIfAborted()
    if (accessToken === token) accessToken = null
    const renewed = accessToken ?? await refresh()
    init.signal?.throwIfAborted()
    return (await send(renewed)).json()
  }
}

export type User = { userId: string; email: string; firstName: string; lastName: string; roles: string[] }
export type Project = { projectId: string; name: string; role: string | null; isActive: boolean; createdAt: string }
export type Invitation = {
  projectId: string; projectName: string; role: string; status: string; expiresAt: string; canAccept: boolean
}

export const getUser = (signal: AbortSignal) => authorized<User>('/auth/me', { signal })
export const getProjects = (signal: AbortSignal) => authorized<Project[]>('/projects', { signal })
export const getInvitation = (id: string, signal: AbortSignal) =>
  authorized<Invitation>('/project-invitations/' + encodeURIComponent(id), { signal })
export const acceptInvitation = (id: string, signal: AbortSignal) =>
  authorized<{ projectId: string }>('/project-invitations/' + encodeURIComponent(id) + '/accept', { method: 'POST', signal })
