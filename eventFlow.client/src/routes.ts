import { redirect } from 'react-router-dom'
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router-dom'
import { acceptInvitation, ApiError, createProject, getInvitation, getProjects, getUser, login, logout, register } from './api/client'

export function returnPath(value: string | null) {
  if (!value?.startsWith('/') || value.startsWith('//')) return '/projects'
  const url = new URL(value, window.location.origin)
  return url.origin === window.location.origin && /^\/(projects|invitations\/accept)(\/|$)/.test(url.pathname)
    ? url.pathname + url.search + url.hash : '/projects'
}

export async function guarded<T>(request: Request, load: () => Promise<T>) {
  try { return await load() } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      const url = new URL(request.url)
      throw redirect('/login?returnTo=' + encodeURIComponent(url.pathname + url.search))
    }
    throw error
  }
}

export async function workspaceLoader({ request, params }: LoaderFunctionArgs) {
  return guarded(request, async () => {
    const [user, projects] = await Promise.all([getUser(request.signal), getProjects(request.signal)])
    const project = projects.find(item => item.projectId.toLowerCase() === params.projectId?.toLowerCase())
    if (params.projectId && !project) throw new ApiError(404, 'This project is unavailable for your account.')
    return { user, projects, project }
  })
}

export async function createProjectAction({ request }: ActionFunctionArgs) {
  const name = String((await request.formData()).get('name') ?? '').trim()
  if (!name) return 'Enter a project name.'
  return guarded(request, async () => {
    try {
      const project = await createProject(name, request.signal)
      return redirect('/projects/' + encodeURIComponent(project.projectId))
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error
      return message(error)
    }
  })
}

function invitationId(request: Request) {
  const id = new URL(request.url).searchParams.get('id')
  return id && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(id) ? id : null
}
export async function invitationLoader({ request }: LoaderFunctionArgs) {
  const id = invitationId(request)
  if (!id) return { invitation: null, invalid: true }
  return guarded(request, async () => {
    try { return { invitation: await getInvitation(id, request.signal), invalid: false } }
    catch (error) {
      if (error instanceof ApiError && error.status === 404) return { invitation: null, invalid: false }
      throw error
    }
  })
}
export async function invitationAction({ request }: ActionFunctionArgs) {
  const id = invitationId(request)
  if (!id) throw new ApiError(404, 'Open the invitation link from your email.')
  return guarded(request, async () => {
    try {
      const result = await acceptInvitation(id, request.signal)
      return redirect('/projects/' + encodeURIComponent(result.projectId))
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error
      return message(error)
    }
  })
}

export function message(error: unknown) {
  return error instanceof ApiError ? error.message : 'Could not reach EventFlow. Check your connection and try again.'
}

export async function accessAction({ request }: ActionFunctionArgs) {
  const data = await request.formData()
  const url = new URL(request.url)
  const target = returnPath(url.searchParams.get('returnTo'))
  const email = String(data.get('email') ?? '').trim()
  const password = String(data.get('password') ?? '')
  try {
    if (url.pathname === '/register') {
      if (password !== data.get('confirmation')) return { error: 'Passwords must match.', field: 'confirmation' }
      await register({ email, password, firstName: String(data.get('firstName')).trim(), lastName: String(data.get('lastName')).trim() })
      return redirect('/login?registered=1&returnTo=' + encodeURIComponent(target))
    }
    await login(email, password)
    return redirect(target)
  } catch (error) { return { error: message(error), field: '' } }
}

export async function logoutAction({ request }: ActionFunctionArgs) {
  const data = await request.formData()
  try { await logout() } catch (error) { return message(error) }
  return redirect('/login?returnTo=' + encodeURIComponent(returnPath(String(data.get('returnTo') ?? ''))))
}
