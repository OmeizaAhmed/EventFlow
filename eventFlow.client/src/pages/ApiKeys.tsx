import { useEffect, useState } from 'react'
import { useNavigate, useNavigation, useOutletContext, useRevalidator, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, ChevronDown, Plus, RefreshCw, Search, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { ApiError } from '../api/client'
import type { Project } from '../api/client'
import { listKeys } from '../api/keys'
import type { ApiKey } from '../api/keys'
import { ApiKeyDialog } from '../components/ApiKeyDialog'
import type { KeyAction } from '../components/ApiKeyDialog'
import { ApiKeyTable, KeyDetails } from '../components/ApiKeyTable'
import { Button } from '../components/Controls'
import { EmptyState, ErrorState, Skeleton } from '../components/Feedback'
import { keyDirectory, keyStatuses, keyTypes, nextKeyUpdate } from '../key-directory'
import '../events.css'
import '../endpoints.css'
import '../api-keys.css'

type Selection = KeyAction | { kind: 'Details'; key: ApiKey }

function useKeys(project: Project) {
  const navigate = useNavigate()
  const [result, setResult] = useState<{ project: Project; keys?: ApiKey[]; error?: ApiError }>()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const controller = new AbortController()
    listKeys(project.projectId, controller.signal).then(keys => {
      if (controller.signal.aborted) return
      setNow(Date.now())
      setResult({ project, keys })
    }).catch(error => {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) {
        void navigate('/login?returnTo=' + encodeURIComponent(location.pathname + location.search))
      } else if (error instanceof ApiError && [403, 404].includes(error.status)) {
        setResult({ project, error })
      } else setResult({ project })
    })
    return () => controller.abort()
  }, [project, navigate])

  useEffect(() => {
    if (!result?.keys) return
    const delay = nextKeyUpdate(result.keys, now)
    if (!Number.isFinite(delay)) return
    const tick = () => setNow(Date.now())
    const timer = window.setTimeout(tick, delay)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [now, result])
  return { keys: result?.keys, status: result?.error?.status, loading: result?.project !== project, now }
}

function KeyDirectory({ keys, now, active, select }: {
  keys: ApiKey[]; now: number; active: boolean; select: (selection: Selection) => void
}) {
  const [params, setParams] = useSearchParams()
  // A pasted key must never become part of the URL or browser history.
  const [query, setQuery] = useState('')
  const { rows, counts, type, status, ascending } = keyDirectory(keys, query, params, now)
  function update(name: string, value: string) {
    if ((params.get(name) ?? '') === value) return
    const next = new URLSearchParams(params)
    if (value) next.set(name, value)
    else next.delete(name)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const sort = () => update('sort', ascending ? '' : 'oldest')
  if (!keys.length) return <EmptyState title="No API keys yet">
    <p>Generate a live API key to publish events to this project.</p>
  </EmptyState>
  return <section className="activity-panel key-directory" aria-label="API key directory">
    <div className="event-toolbar key-toolbar">
      <div className="endpoint-tabs" role="group" aria-label="Key type">
        {keyTypes.map(tab => <button type="button" key={tab} aria-pressed={type === tab}
          onClick={() => update('type', tab === 'All' ? '' : tab)}>
          {tab !== 'All' && <i aria-hidden="true" data-status={tab === 'Live' ? 'Active' : undefined} />}
          {tab} <span>{counts[tab].toLocaleString()}</span>
        </button>)}
      </div>
      <div className="event-filter">
        <Search />
        <input type="search" value={query} aria-label="Search by prefix or ID" placeholder="Search by prefix or ID"
          autoComplete="off" spellCheck={false} onChange={event => setQuery(event.target.value)} />
        <button className="icon-button endpoint-sort" type="button" onClick={sort}
          aria-label={ascending ? 'Sort newest first' : 'Sort oldest first'}>
          {ascending ? <ArrowUp /> : <ArrowDown />}
        </button>
      </div>
      <div className="key-filter">
        <SlidersHorizontal />
        <select aria-label="Filter by status" value={status} onChange={event => update('status', event.target.value)}>
          <option value="">All statuses</option>
          {keyStatuses.map(value => <option key={value}>{value}</option>)}
        </select>
        <ChevronDown />
      </div>
      {status && <button className="key-applied" type="button" onClick={() => update('status', '')}>
        {status} · Clear status
      </button>}
    </div>
    <p className="sr-only" role="status">{rows.length} keys shown</p>
    {rows.length ? <ApiKeyTable rows={rows} now={now} active={active} ascending={ascending} sort={sort} select={select} /> :
      <EmptyState title="No matching API keys">
        <Button onClick={() => { setQuery(''); setParams({}, { replace: true }) }}>Clear filters</Button>
      </EmptyState>}
  </section>
}

export default function ApiKeys() {
  const project = useOutletContext<Project>()
  const { keys, loading, now, status } = useKeys(project)
  const [selection, select] = useState<Selection | null>(null)
  const close = () => select(null)
  const navigation = useNavigation()
  const refresh = useRevalidator()
  const pending = loading || navigation.state !== 'idle' || refresh.state !== 'idle'
  const reload = () => void refresh.revalidate()

  if (status) return <ErrorState title={status === 403 ? 'Access restricted' : 'Page unavailable'}>
    <p>Check your project access before trying again.</p>
    <Button disabled={pending} onClick={reload}>Try again</Button>
  </ErrorState>
  return <div className="events-page keys-page" aria-busy={pending}>
    <header className="overview-heading">
      <div className="project-caption">
        <h1>API keys</h1>
        <span className="event-count">{keys?.length.toLocaleString() ?? '—'}</span>
      </div>
      <div className="overview-actions">
        <Button className="endpoint-refresh" aria-label="Refresh" aria-disabled={pending} onClick={pending ? undefined : reload}>
          <RefreshCw className={pending ? 'spin' : undefined} /><span>Refresh</span>
        </Button>
        <Button variant="primary" aria-haspopup="dialog" disabled={!project.isActive || pending}
          onClick={() => select({ kind: 'Generate' })}><Plus />Generate key</Button>
      </div>
    </header>
    {pending && keys && <span className="sr-only" role="status">Refreshing API keys…</span>}
    {!project.isActive && <p>Activate this project to generate or rotate API keys.</p>}
    {keys ? <KeyDirectory keys={keys} now={now} active={project.isActive} select={select} /> :
      loading ? <Skeleton label="Loading API keys" /> :
        <ErrorState title="Could not load API keys"><Button disabled={pending} onClick={reload}>Try again</Button></ErrorState>}
    <p className="key-note"><ShieldCheck />Full keys are shown only when you generate or rotate them.</p>
    {selection && (selection.kind === 'Details' ?
      <KeyDetails item={selection.key} close={close} now={now} /> :
      <ApiKeyDialog project={project} action={selection} close={close} refresh={reload} now={now} />)}
  </div>
}
