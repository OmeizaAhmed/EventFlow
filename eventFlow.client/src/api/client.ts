export class ApiError extends Error {
  readonly status: number
  readonly errors?: Record<string, string[]>
  readonly code?: string
  constructor(status: number, message: string, errors?: Record<string, string[]>, code?: string) {
    super(message)
    this.status = status
    this.errors = errors
    this.code = code
  }
}

export async function request(path: string, init?: RequestInit) {
  const response = await fetch('/api' + path, { credentials: 'same-origin', redirect: 'error', ...init })
  const contentType = response.headers.get('content-type')
  if (([502, 503, 504].includes(response.status) && !contentType?.includes('application/problem+json')) || contentType?.includes('text/html')) {
    throw new ApiError(502, import.meta.env.DEV
      ? 'Could not reach the EventFlow API. Check the API launch profile and Vite proxy target.'
      : 'The EventFlow API is unavailable. Please try again later.')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const detail = body?.error ?? body?.detail ?? body?.title
    throw new ApiError(response.status, typeof detail === 'string' ? detail : 'The request could not be completed.', body?.errors, body?.code)
  }
  return response
}

let accessToken: string | null = null
let refreshRequest: Promise<string> | undefined
const sessionHintKey = 'eventflow.session'

// Only the public entry route uses this hint. The API authenticates protected requests.
export function hasSessionHint() {
  if (accessToken) return true
  try { return localStorage.getItem(sessionHintKey) === '1' } catch { return false }
}

function rememberSession(active: boolean) {
  try {
    if (active) localStorage.setItem(sessionHintKey, '1')
    else localStorage.removeItem(sessionHintKey)
  } catch { /* The session still works when browser storage is unavailable. */ }
}

async function readToken(response: Response) {
  const body: { token: string } = await response.json()
  accessToken = body.token
  rememberSession(true)
  return body.token
}

function refresh() {
  // The API rotates the refresh cookie. Concurrent requests must share one renewal.
  refreshRequest ??= request('/auth/refresh', { method: 'POST' })
    .then(readToken)
    .catch(error => {
      if (error instanceof ApiError && error.status === 401) rememberSession(false)
      throw error
    })
    .finally(() => { refreshRequest = undefined })
  return refreshRequest
}

export async function login(email: string, password: string) {
  await refreshRequest?.catch(() => {})
  await readToken(await request('/auth/login', jsonPost({ email, password })))
}

export async function register(fields: { email: string; password: string; firstName: string; lastName: string }) {
  await request('/auth/register', jsonPost(fields))
}

export function jsonPost(value: object): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) }
}

export async function logout() {
  await refreshRequest?.catch(() => {})
  await request('/auth/logout', { method: 'POST' })
  accessToken = null
  rememberSession(false)
}

async function authorizedResponse(path: string, init: RequestInit) {
  const token = accessToken ?? await refresh()
  init.signal?.throwIfAborted()
  const send = (bearer: string) => {
    const headers = new Headers(init.headers)
    headers.set('Authorization', 'Bearer ' + bearer)
    return request(path, { ...init, headers })
  }
  try {
    return await send(token)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
    init.signal?.throwIfAborted()
    if (accessToken === token) accessToken = null
    const renewed = accessToken ?? await refresh()
    init.signal?.throwIfAborted()
    return send(renewed)
  }
}

export async function authorized<T>(path: string, init: RequestInit = {}): Promise<T> {
  return (await authorizedResponse(path, init)).json()
}

export async function authorizedNoContent(path: string, init: RequestInit): Promise<void> {
  await authorizedResponse(path, init)
}

export type User = { userId: string; email: string; firstName: string; lastName: string; roles: string[] }
export type Project = { projectId: string; name: string; role: string | null; isActive: boolean; createdAt: string }
export type Invitation = {
  projectId: string; projectName: string; role: string; status: string; expiresAt: string; canAccept: boolean
}

export const getUser = (signal: AbortSignal) => authorized<User>('/auth/me', { signal })
export const getProjects = (signal: AbortSignal) => authorized<Project[]>('/projects', { signal })
export const createProject = (name: string, signal: AbortSignal) =>
  authorized<Project>('/projects', { ...jsonPost({ name }), signal })
export const getInvitation = (id: string, signal: AbortSignal) =>
  authorized<Invitation>('/project-invitations/' + encodeURIComponent(id), { signal })
export const acceptInvitation = (id: string, signal: AbortSignal) =>
  authorized<{ projectId: string }>('/project-invitations/' + encodeURIComponent(id) + '/accept', { method: 'POST', signal })
