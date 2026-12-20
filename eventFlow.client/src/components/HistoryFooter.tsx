import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { maxPage, pageSizes } from '../event-history'
import { Button } from './Controls'

type Paging = { page: number; pageSize: number }
type Props = { query: Paging; update: (changes: Partial<Paging>) => void; total: number; label: string }

export function HistoryFooter({ query, update, total, label }: Props) {
  const { page, pageSize } = query
  const start = (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, total)
  return <footer className="event-footer">
    <label>Rows per page
      <span>
        <select value={pageSize} onChange={e => update({ pageSize: Number(e.target.value) })}>
          {pageSizes.map(size => <option key={size}>{size}</option>)}
        </select>
        <ChevronDown aria-hidden="true" />
      </span>
    </label>
    <nav aria-label={label}>
      <span role="status">{start.toLocaleString()}–{end.toLocaleString()} of {total.toLocaleString()}</span>
      <Button aria-label="Previous page" disabled={page === 1} onClick={() => update({ page: page - 1 })}>
        <ChevronLeft />
      </Button>
      <Button aria-label="Next page" disabled={end >= total || page >= maxPage} onClick={() => update({ page: page + 1 })}>
        <ChevronRight />
      </Button>
    </nav>
  </footer>
}
