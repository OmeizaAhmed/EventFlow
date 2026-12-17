import type { Key, ReactNode } from 'react'

type Column<T> = { key: string; heading: string; cell: (row: T) => ReactNode }
type Props<T> = {
  label: string; columns: Column<T>[]; rows: T[]; rowKey: (row: T) => Key
  empty: ReactNode; busy?: boolean
}
export function DataTable<T>({ label, columns, rows, rowKey, empty, busy }: Props<T>) {
  return <div className="table-scroll" role="region" aria-label={label} tabIndex={0} aria-busy={busy}>
    <table className={rows.length ? 'responsive-table' : undefined}><caption className="sr-only">{label}</caption>
      <thead><tr>{columns.map(column => <th key={column.key} scope="col">{column.heading}</th>)}</tr></thead>
      <tbody>{rows.length ? rows.map(row => <tr key={rowKey(row)}>
        {columns.map(column => <td key={column.key}>
          <span className="cell-label" aria-hidden="true">{column.heading}</span>
          {column.cell(row)}
        </td>)}
      </tr>) : <tr><td colSpan={columns.length}>{empty}</td></tr>}</tbody>
    </table>
  </div>
}
