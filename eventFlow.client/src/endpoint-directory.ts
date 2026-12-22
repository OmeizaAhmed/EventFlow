import type { Endpoint } from './api/overview'
import { directoryRows } from './project-directory.ts'

export function endpointDirectory(endpoints: Endpoint[], query: string, params: URLSearchParams) {
  const term = query.trim().toLowerCase()
  const matches = endpoints.filter(endpoint =>
    [endpoint.description, endpoint.url, endpoint.endpointId].some(value => value.toLowerCase().includes(term)),
  )
  return directoryRows(matches, params)
}

export function endpointUrlError(input: string) {
  const url = input.trim()
  const invalid = 'Enter a valid HTTPS endpoint URL.'
  if (!/^https:\/\/[^/?#]/i.test(url) || /[\s\\]/.test(url)) return invalid
  if (/^https:\/\/[^/?#]*@/i.test(url)) return 'Remove credentials from the endpoint URL.'
  try {
    const parsed = new URL(url)
    if (parsed.port === '0') return invalid
  } catch {
    return invalid
  }
}
