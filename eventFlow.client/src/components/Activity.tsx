import { Fragment, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Activity, ArrowUpRight, Check, ChevronDown, ChevronRight, Copy, Webhook } from 'lucide-react'
import { ApiError } from '../api/client'
import { destination, listDeliveries, projectBase } from '../api/overview'
import type { Delivery, Endpoint, EventRow, Page } from '../api/overview'
import { Button } from './Controls'
import { DataTable } from './DataTable'
import { EmptyState, Skeleton, StatusBadge } from './Feedback'
import { useToast } from './toast-context'
import { message } from '../routes'

export function CopyButton({ value, label, success, onError }: {
  value: string; label: string; success: string; onError?: (message: string) => void
}) {
  const notify = useToast()
  const [copied, setCopied] = useState<string | null>(null)
  useEffect(() => {
    if (copied === null) return
    const timer = window.setTimeout(() => setCopied(null), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      onError?.('')
      setCopied(value)
    } catch {
      setCopied(null)
      if (onError) onError('Copy unavailable. Select the text and copy it manually.')
      else notify('Copy unavailable')
    }
  }
  return <button type="button" className="icon-button" aria-label={label} onClick={copy}>
    {copied === value ? <Check /> : <Copy />}
    <span className="sr-only" role="status">{copied === value ? success : ''}</span>
  </button>
}

export function CopyId({ value, to }: { value: string; to?: string }) {
  const short = <code>{value.slice(0, 8)}</code>
  return <span className="copy-id">
    {to ? <Link to={to}>{short}<ArrowUpRight /></Link> : short}
    <CopyButton value={value} label={'Copy ID ' + value} success="ID copied" />
  </span>
}

export function Timestamp({ value, children }: { value: string; children: string }) {
  const absolute = new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' })
  return <time className="received" dateTime={value} tabIndex={0} aria-label={absolute}>
    {children}
    <span>{absolute}</span>
  </time>
}

export function Received({ value }: { value: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000)
    return () => window.clearInterval(timer)
  }, [])
  const date = new Date(value)
  const seconds = (date.getTime() - now) / 1000
  const [unit, divisor] =
    Math.abs(seconds) >= 86400
      ? (['day', 86400] as const)
      : Math.abs(seconds) >= 3600
        ? (['hour', 3600] as const)
        : Math.abs(seconds) >= 60
          ? (['minute', 60] as const)
          : (['second', 1] as const)
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })
  return <Timestamp value={value}>{relative.format(Math.round(seconds / divisor), unit)}</Timestamp>
}

export function Pager({ data }: { data: { page: number; pageSize: number; totalCount: number } }) {
  const [params, set] = useSearchParams()
  const { state } = useLocation()
  const pages = Math.ceil(data.totalCount / data.pageSize)
  function change(page: number) {
    const next = new URLSearchParams(params)
    next.set('page', String(page))
    set(next, { state })
  }
  return pages > 1 || data.page > 1 ? (
    <div className="pager">
      <Button disabled={data.page <= 1} onClick={() => change(data.page - 1)}>
        Previous
      </Button>
      <span>
        Page {data.page} of {pages}
      </span>
      <Button disabled={data.page >= pages} onClick={() => change(data.page + 1)}>
        Next
      </Button>
    </div>
  ) : null
}

type DeliveryProps = { projectId: string; endpoints: Endpoint[]; rows: Delivery[] }
export function DeliveryTable({ projectId, endpoints, rows }: DeliveryProps) {
  const base = projectBase(projectId)
  return (
    <DataTable
      label="Deliveries"
      rows={rows}
      rowKey={(row) => row.deliveryId}
      empty={<EmptyState title="No deliveries recorded" />}
      columns={[
        {
          key: 'type',
          heading: 'Event type',
          cell: (r) => (
            <Link to={base + '/deliveries/' + r.deliveryId}>
              <code>{r.eventType}</code>
            </Link>
          ),
        },
        { key: 'endpoint', heading: 'Destination', cell: (r) => destination(r, endpoints) },
        { key: 'status', heading: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
        { key: 'time', heading: 'Created', cell: (r) => <Received value={r.createdAt} /> },
      ]}
    />
  )
}

function Fanout({
  projectId,
  event,
  endpoints,
}: {
  projectId: string
  event: EventRow
  endpoints: Endpoint[]
}) {
  const [page, setPage] = useState(1)
  const [version, retry] = useState(0)
  const [result, setResult] = useState<Page<Delivery> | string | null>(null)
  const navigate = useNavigate()
  const base = projectBase(projectId)
  useEffect(() => {
    const controller = new AbortController()
    listDeliveries(projectId, controller.signal, {
      eventId: event.eventId,
      page: String(page),
      pageSize: '10',
    })
      .then((value) => {
        if (!controller.signal.aborted) setResult(value)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          void navigate(
            '/login?returnTo=' + encodeURIComponent(location.pathname + location.search + location.hash),
          )
        } else setResult(message(error))
      })
    return () => controller.abort()
  }, [projectId, event, page, version, navigate])
  if (!result) return <Skeleton label="Loading destinations" />
  if (typeof result === 'string')
    return (
      <p role="alert">
        {result}{' '}
        <Button
          onClick={() => {
            setResult(null)
            retry(version + 1)
          }}
        >
          Retry destinations
        </Button>
      </p>
    )
  if (!result.totalCount) return <p>No deliveries recorded for this event.</p>
  return (
    <>
      <div className="fanout">
        <div className="event-source"><Activity /><code>{event.eventType}</code></div>
        <ul aria-label="Delivery destinations">
          {result.items.map((row) => (
            <li key={row.deliveryId}>
              <Link className="destination" to={base + '/deliveries/' + row.deliveryId}>
                <Webhook /><span>{destination(row, endpoints)}</span>
                <StatusBadge status={row.status} /><ChevronRight />
              </Link>
              {row.replayOfDeliveryId && (
                <small>Replay of{' '}
                  <Link to={base + '/deliveries/' + row.replayOfDeliveryId}>
                    {row.replayOfDeliveryId.slice(0, 8)}
                  </Link>
                </small>
              )}
            </li>
          ))}
        </ul>
      </div>
      {result.totalCount > result.pageSize && (
        <div className="pager">
          <Button
            disabled={page === 1}
            onClick={() => {
              setResult(null)
              setPage(page - 1)
            }}
          >
            Previous destinations
          </Button>
          <Button
            disabled={page * result.pageSize >= result.totalCount}
            onClick={() => {
              setResult(null)
              setPage(page + 1)
            }}
          >
            Next destinations
          </Button>
        </div>
      )}
    </>
  )
}

export function EventsTable({
  rows,
  projectId,
  endpoints,
  expandFirst = false,
  showDetails = false,
}: {
  rows: EventRow[]
  projectId: string
  endpoints: Endpoint[]
  expandFirst?: boolean
  showDetails?: boolean
}) {
  const location = useLocation()
  const navigate = useNavigate()
  if (!rows.length) return <EmptyState title="No events recorded yet" />
  const linkState = showDetails ? { eventsSearch: location.search, eventsHash: location.hash } : undefined
  return (
    <div className="table-scroll event-table">
      <table>
        <caption className="sr-only">Event activity</caption>
        <thead>
          <tr>
            {['Event type', 'Event ID', 'Deliveries', 'Received'].map((label) => (
              <th scope="col" key={label}>
                {label}
              </th>
            ))}
            {showDetails && <th scope="col"><span className="sr-only">Details</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((event, index) => {
            const id = 'destinations-' + event.eventId
            const details = projectBase(projectId) + '/events/' + event.eventId
            const open = location.hash ? location.hash === '#' + id : expandFirst && index === 0
            return (
              <Fragment key={id}>
                <tr className={open ? 'expanded-event' : undefined}>
                  <td>
                    <div className="event-type">
                      <button
                        className="icon-button"
                        aria-expanded={open}
                        aria-controls={id}
                        aria-label={'Destinations for ' + event.eventType}
                        onClick={() =>
                          void navigate(
                            {
                              pathname: location.pathname,
                              search: location.search,
                              hash: open ? (expandFirst ? '#collapsed' : '') : '#' + id,
                            },
                            { replace: true, preventScrollReset: true },
                          )
                        }
                      >
                        {open ? <ChevronDown /> : <ChevronRight />}
                      </button>
                      <Link to={details} state={linkState}>
                        <code>{event.eventType}</code>
                      </Link>
                    </div>
                  </td>
                  <td>
                    <CopyId value={event.eventId} />
                  </td>
                  <td>{event.deliveryCount}<span className="mobile-delivery-label">
                    {event.deliveryCount === 1 ? ' delivery' : ' deliveries'}
                  </span></td>
                  <td>
                    <Received value={event.createdAt} />
                  </td>
                  {showDetails && <td>
                    <Link className="event-details-link" to={details} state={linkState} aria-label={'Details for ' + event.eventType}>
                      Details <ArrowUpRight />
                    </Link>
                  </td>}
                </tr>
                <tr hidden={!open} id={id}>
                  <td colSpan={showDetails ? 5 : 4}>
                    {open && <Fanout key={event.deliveryCount} projectId={projectId} event={event} endpoints={endpoints} />}
                  </td>
                </tr>
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
