import { canManageSetup } from './overview-model.ts'

export const projectNameLimit = 200

export function projectPermissions(role: string | null) {
  const manage = canManageSetup(role)
  return {
    rename: manage || role === 'Developer',
    changeStatus: manage,
    transferOwnership: role === 'Owner',
  }
}

export function projectNameError(value: string) {
  if (!value.trim()) return 'Enter a project name.'
  if (value.length > projectNameLimit) return `Use ${projectNameLimit} characters or fewer.`
}
