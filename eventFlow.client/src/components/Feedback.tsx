import { CircleAlert, Inbox, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <section className="state"><Inbox aria-hidden="true" /><h2>{title}</h2>{children}</section>
}
export function ErrorState({ title, children }: { title: string; children?: ReactNode }) {
  return <section className="state"><CircleAlert aria-hidden="true" /><h2>{title}</h2>{children}</section>
}
export function Skeleton({ label = 'Loading workspace' }: { label?: string }) {
  return <div className="skeleton" role="status"><span className="sr-only">{label}</span>
    <i /><i /><i /></div>
}

const labels = new Map([
  ['Queued', 'Queued'], ['Processing', 'Processing'], ['Delivered', 'Delivered'],
  ['Failed', 'Failed'], ['RetryScheduled', 'Retry scheduled'], ['DeadLetter', 'Dead letter'],
  ['Active', 'Active'], ['Inactive', 'Inactive'],
])
export function StatusBadge({ status }: { status: string }) {
  return <span className="badge" data-status={labels.has(status) ? status : 'Unknown'}>
    {status === 'DeadLetter' ? <TriangleAlert aria-hidden="true" /> : <i aria-hidden="true" />}
    {labels.get(status) ?? status}
  </span>
}
