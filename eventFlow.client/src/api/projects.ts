import { authorized, authorizedNoContent, jsonPost } from './client'
import type { Project } from './client'
import { projectBase } from './overview'

export const getProject = (id: string, signal: AbortSignal) =>
  authorized<Project>(projectBase(id), { signal })

export const renameProject = (id: string, name: string) =>
  authorized<Project>(projectBase(id), { ...jsonPost({ name }), method: 'PUT' })

export const setProjectActive = (id: string, active: boolean) =>
  authorizedNoContent(projectBase(id) + (active ? '/activate' : '/deactivate'), { method: 'POST' })
