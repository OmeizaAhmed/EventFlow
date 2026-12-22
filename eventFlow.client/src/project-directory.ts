import type { Project } from './api/client'

export const roles = ['Owner', 'Admin', 'Developer', 'ReadOnly']
export const statuses = ['All', 'Active', 'Inactive'] as const

export function roleLabel(role: string | null) {
  return role === 'ReadOnly' ? 'Read only' : role ?? '—'
}

export function projectDirectory(projects: Project[], params: URLSearchParams) {
  const query = params.get('q') ?? ''
  const term = query.trim().toLowerCase()
  const role = roles.find(value => value === params.get('role')) ?? ''

  const matches = projects.filter(project =>
    (!role || project.role === role) &&
    (project.name.toLowerCase().includes(term) || project.projectId.toLowerCase().includes(term)),
  )
  return { query, role, ...directoryRows(matches, params) }
}

// Count matches before applying the selected tab. Sort the filtered copy only.
export function directoryRows<T extends { isActive: boolean; createdAt: string }>(matches: T[], params: URLSearchParams) {
  const status = statuses.find(value => value === params.get('status')) ?? 'All'
  const ascending = params.get('sort') === 'oldest'
  const active = matches.filter(item => item.isActive).length
  const counts = { All: matches.length, Active: active, Inactive: matches.length - active }
  const rows = matches.filter(item => status === 'All' || item.isActive === (status === 'Active'))
  rows.sort((a, b) => (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * (ascending ? 1 : -1))
  return { status, ascending, counts, rows }
}
