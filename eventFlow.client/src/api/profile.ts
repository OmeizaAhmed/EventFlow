import { authorized, jsonPost } from './client'
import type { Project, User } from './client'
import type { Page } from './overview'
import { profileProjectLimit } from '../profile'
import type { Names } from '../profile'

export const editProfile = (changes: Partial<Names>) =>
  authorized<User>('/auth/me', { ...jsonPost(changes), method: 'PATCH' })

export const getProfileProjects = (signal: AbortSignal) =>
  authorized<Page<Project>>('/v2/projects?pageSize=' + profileProjectLimit, { signal })
