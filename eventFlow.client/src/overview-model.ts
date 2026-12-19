export function canManageSetup(role: string | null) {
  return role === 'Owner' || role === 'Admin'
}

export function consistentTotals(total: number | undefined, counts: (number | undefined)[]) {
  if (total === undefined || total <= 0) return false
  let sum = 0
  for (const count of counts) {
    if (count === undefined || count < 0) return false
    sum += count
  }
  return sum === total
}

export function showSetup(events: number | undefined, delivered: number | undefined) {
  return events === 0 || (events !== undefined && delivered === 0)
}

export type SetupProgress = {
  liveKey: boolean | undefined
  endpoint: boolean | undefined
  subscription: boolean | undefined
  published: boolean
}

export function nextSetupStep(progress: SetupProgress, manage: boolean) {
  if (manage) {
    if (!progress.liveKey) return 'key'
    if (!progress.endpoint) return 'endpoint'
    if (!progress.subscription) return 'subscription'
  }
  return progress.published ? 'verify' : 'publish'
}
