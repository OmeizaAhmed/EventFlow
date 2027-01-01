import { useCallback, useId, useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { ChevronDown, ChevronLeft, ChevronRight, Clock3, Search, Webhook } from 'lucide-react'
import { targets } from '../../api/recovery'
import type { Target } from '../../api/recovery'
import { localInput, ranges, windowText } from '../../recovery'
import type { Scope } from '../../recovery'
import { Button, Field } from '../Controls'
import { Modal } from '../Overlay'
import { useRead } from './hooks'

export function Choose({ label, icon: Icon, value, choices, change }: {
  label: string; icon?: LucideIcon; value: string; choices: Record<string, string>; change: (v: string) => void
}) {
  return <label className={'endpoint-filter replay-select' + (!Icon ? ' plain' : '')}>
    {Icon && <Icon aria-hidden="true" />}
    <select aria-label={label} value={value} onChange={e => change(e.target.value)}>
      {Object.entries(choices).map(([key, name]) => <option value={key} key={key}>{name}</option>)}
    </select>
    <ChevronDown aria-hidden="true" />
  </label>
}

export function EndpointPicker({ id, selected, name, select, required = false }: {
  id: string; selected?: string; name?: string; select: (target?: Target) => void; required?: boolean
}) {
  const [open, setOpen] = useState(false)
  return <>
    <Button className="target-picker" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Webhook /><span>{selected ? name || selected.slice(0, 8) : required ? 'Choose endpoint' : 'All endpoints'}</span><ChevronDown />
    </Button>
    {open && <TargetSearch id={id} required={required} close={() => setOpen(false)}
      select={target => { setOpen(false); select(target) }} />}
  </>
}

function TargetSearch({ id, required, select, close }: {
  id: string; required: boolean; select: (t?: Target) => void; close: () => void
}) {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const load = useCallback((signal: AbortSignal) => targets(id, q.trim(), page, signal), [id, q, page])
  const { data, error, retry } = useRead(load, q ? 250 : 0)
  return <Modal title="Choose endpoint" onClose={close} className="target-search">
    <label className="event-filter"><Search />
      <input type="search" aria-label="Search endpoints" placeholder="Search by name, URL or ID" value={q}
        onChange={e => { setQ(e.target.value); setPage(1) }} />
    </label>
    <div className="target-list">
      {!required && <Button variant="quiet" onClick={() => select()}>All endpoints</Button>}
      {error ? <p role="alert">{error} <Button onClick={retry}>Try again</Button></p>
        : !data ? <p role="status">Loading endpoints…</p>
        : !data.items.length ? <p>No endpoints found.</p>
        : data.items.map(t => <Button key={t.id} variant="quiet" disabled={required && !t.active} onClick={() => select(t)}>
          <Webhook /><span>{t.name}{!t.active && ' · Inactive'}</span><code>{t.id.slice(0, 8)}</code>
        </Button>)}
    </div>
    {data && data.totalCount > data.pageSize && <div className="actions">
      <Button disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft />Previous</Button>
      <Button disabled={page * data.pageSize >= data.totalCount} onClick={() => setPage(page + 1)}>Next<ChevronRight /></Button>
    </div>}
  </Modal>
}

export function TimePicker({ scope, change, history = false, required = false, preset }: {
  scope: Scope; change: (change: Scope) => void; history?: boolean; required?: boolean; preset?: string
}) {
  const [open, setOpen] = useState(false)
  const custom = !!(scope.from || scope.before)
  const options: Record<string, string> = history ? { '7d': 'Last 7 days', '24h': 'Last 24 hours' } : ranges
  const window = scope.from && scope.before ? windowText(scope.from, scope.before) : 'Custom dates'
  function choose(range: string) {
    if (range === 'edit') return setOpen(true)
    if (history && range) {
      const end = new Date()
      change({ from: new Date(end.getTime() - (range === '7d' ? 7 : 1) * 86400000).toISOString(), before: end.toISOString() })
    } else change({ range: range || undefined, from: undefined, before: undefined })
  }
  return <>
    <div title={custom ? window : undefined}>
      <Choose label={history ? 'Started during' : 'Time range'} icon={Clock3} value={custom ? 'current' : scope.range || ''}
        choices={{ '': required ? 'Choose time range' : 'All time', ...options,
          ...(custom ? { current: preset && options[preset] ? options[preset] + ' · fixed' : 'Custom range' } : {}),
          edit: custom ? 'Edit range…' : 'Custom range…' }} change={choose} />
    </div>
    {open && <DateRange from={scope.from} before={scope.before} close={() => setOpen(false)}
      apply={value => { setOpen(false); change(value) }} />}
  </>
}

function DateRange({ from, before, close, apply }: {
  from?: string; before?: string; close: () => void; apply: (v: Scope) => void
}) {
  const [start, setStart] = useState(localInput(from))
  const [end, setEnd] = useState(localInput(before || new Date().toISOString()))
  const invalid = !!start && !!end && !(Date.parse(start) < Date.parse(end))
  return <Modal title="Custom range" onClose={close}>
    <p className="muted">Local time · {Intl.DateTimeFormat().resolvedOptions().timeZone}. The end is excluded.</p>
    <Field label="From" type="datetime-local" value={start} onChange={e => setStart(e.target.value)} />
    <Field label="Before" type="datetime-local" value={end} onChange={e => setEnd(e.target.value)}
      error={invalid ? 'Choose an end later than the start.' : undefined} />
    <div className="actions"><Button onClick={close}>Cancel</Button>
      <Button variant="primary" disabled={!start || !end || invalid} onClick={() => apply({
        range: undefined, from: new Date(start).toISOString(), before: new Date(end).toISOString(),
      })}>Apply range</Button></div>
  </Modal>
}

export function EventType({ value, change }: { value?: string; change: (s: string) => void }) {
  const id = useId()
  return <Field id={id} label="Event type" maxLength={100} placeholder="All event types" value={value || ''}
    onChange={e => change(e.target.value)} />
}
