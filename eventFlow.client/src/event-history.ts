export const pageSizes = [5, 10, 25, 50, 100]
export const defaultPageSize = 25
export const maxPage = 1_000_000
export const eventTypeLimit = 100

export type EventQuery = { eventType: string; page: number; pageSize: number }

export function readPaging(params: URLSearchParams) {
  const page = Number(params.get('page'))
  const size = Number(params.get('pageSize'))
  return {
    page: Number.isInteger(page) && page > 0 ? Math.min(page, maxPage) : 1,
    pageSize: pageSizes.includes(size) ? size : defaultPageSize,
  }
}

export function readEventQuery(params: URLSearchParams): EventQuery {
  return { eventType: params.get('eventType')?.trim() ?? '', ...readPaging(params) }
}

// Changing the filter or page size always starts a new result set.
export function eventParams(current: EventQuery, change: Partial<EventQuery>) {
  const { eventType, pageSize, page } = { ...current, ...change }
  const params = new URLSearchParams()
  if (eventType.trim()) params.set('eventType', eventType.trim())
  if (pageSize !== defaultPageSize) params.set('pageSize', String(pageSize))
  if (page > 1 && eventType.trim() === current.eventType && pageSize === current.pageSize)
    params.set('page', String(page))
  return params
}
