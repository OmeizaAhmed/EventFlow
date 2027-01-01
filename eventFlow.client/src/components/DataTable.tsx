import { Fragment, type Key, type ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'

type Column<T> = {
  key: string
  heading: string
  hideHeading?: boolean
  cell: (row: T) => ReactNode
  sort?: { ascending: boolean; toggle: () => void }
}
type Props<T> = {
  label: string; columns: Column<T>[]; rows: T[]; rowKey: (row: T) => Key
  empty: ReactNode; busy?: boolean
  expandedRow?: (row: T) => ReactNode
}
export function DataTable<T>({ label, columns, rows, rowKey, empty, busy, expandedRow }: Props<T>) {
  return <div className="table-scroll" role="region" aria-label={label} tabIndex={0} aria-busy={busy}>
    <table className={rows.length ? 'responsive-table' : undefined}><caption className="sr-only">{label}</caption>
      <thead><tr>{columns.map(({ key, heading, hideHeading, sort }) =>
        <th key={key} scope="col" aria-sort={sort ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
          {sort ? <button type="button" onClick={sort.toggle}>
            {heading}{sort.ascending ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
          </button> : <span className={hideHeading ? 'sr-only' : undefined}>{heading}</span>}
        </th>
      )}</tr></thead>
      <tbody>{rows.length ? rows.map(row => <Fragment key={rowKey(row)}><tr>
        {columns.map(column => <td key={column.key}>
          <span className="cell-label" aria-hidden="true">{column.heading}</span>
          {column.cell(row)}
        </td>)}
      </tr>{expandedRow?.(row)}</Fragment>) : <tr><td colSpan={columns.length}>{empty}</td></tr>}</tbody>
    </table>
  </div>
}
