import type { Project, User } from './api/client'

export type Names = Pick<User, 'firstName' | 'lastName'>
export const nameLimit = 50

export function initials({ firstName, lastName }: Names) {
  return ([...firstName.trim()][0] ?? '') + ([...lastName.trim()][0] ?? '')
}

export function profileChanges(user: Names, draft: Names) {
  const changes: Partial<Names> = {}
  const errors: Partial<Names> = {}
  for (const field of ['firstName', 'lastName'] as const) {
    const value = draft[field]
    if (value === user[field]) continue
    if (!value.trim() || value.includes('\0') || value.length > nameLimit) {
      errors[field] = `Enter a nonblank name of at most ${nameLimit} characters.`
    } else if (value.trim() !== user[field]) {
      changes[field] = value.trim()
    }
  }
  return { changes, errors, canSave: !errors.firstName && !errors.lastName && Object.keys(changes).length > 0 }
}

export const profileProjectLimit = 3

export function profileProjects(projects: Project[], current?: Project) {
  const ordered = current
    ? [current, ...projects.filter(project => project.projectId.toLowerCase() !== current.projectId.toLowerCase())]
    : projects
  return ordered.slice(0, profileProjectLimit)
}
