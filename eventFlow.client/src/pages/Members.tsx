import { useEffect, useState } from 'react'
import { Link, useLoaderData, useNavigate, useRevalidator, useRouteLoaderData, useSearchParams } from 'react-router-dom'
import { ChevronDown, Info, RefreshCw, Search, SlidersHorizontal, UserPlus } from 'lucide-react'
import type { Project } from '../api/client'
import { ApiError } from '../api/client'
import { listInvitations } from '../api/members'
import type { Member, ProjectInvitation } from '../api/members'
import { Button } from '../components/Controls'
import { EmptyState, ErrorState, Skeleton } from '../components/Feedback'
import { MemberDetails, MemberDialog } from '../components/MemberDialogs'
import type { MemberChange } from '../member-directory'
import { InvitationTable, MemberTable } from '../components/MemberTables'
import { OverviewAction } from '../components/OverviewAction'
import { isPending, memberDirectory } from '../member-directory'
import type { membersLoader } from '../overview-loaders'
import { canManageSetup } from '../overview-model'
import { roleLabel } from '../project-directory'
import { message } from '../routes'
import type { workspaceLoader } from '../routes'
import '../events.css'
import '../endpoints.css'
import '../members.css'

// The roster is public to the team. Only request invitations after checking the viewer's project role.
function useInvitations(project: Project) {
  const enabled = canManageSetup(project.role)
  const navigate = useNavigate()
  const [result, setResult] = useState<{ project: Project; items?: ProjectInvitation[]; error?: string }>()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    listInvitations(project.projectId, controller.signal).then(items => {
      if (controller.signal.aborted) return
      setNow(Date.now())
      setResult({ project, items })
    }).catch(error => {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) {
        void navigate('/login?returnTo=' + encodeURIComponent(location.pathname + location.search))
      } else setResult({ project, error: message(error) })
    })
    return () => controller.abort()
  }, [enabled, project, navigate])

  useEffect(() => {
    if (!enabled || !result?.items?.length) return
    const midnight = new Date(now)
    midnight.setHours(24, 0, 0, 0)
    const next = result.items.reduce((time, item) =>
      isPending(item, now) ? Math.min(time, Date.parse(item.expiresAt)) : time, midnight.getTime())
    const tick = () => setNow(Date.now())
    const timer = window.setTimeout(tick, next - Date.now())
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [enabled, now, result])

  const loading = enabled && result?.project !== project
  return { now, loading, error: result?.error, items: result?.items?.filter(item => isPending(item, now)) }
}

type Selection = MemberChange | { kind: 'details'; member: Member } | { kind: 'invite' }

function Directory({ members, invitations, pending, userId, role, now, select }: {
  members: Member[]; invitations: ProjectInvitation[]; pending: boolean; userId: string
  role: string | null; now: number; select: (value: Selection) => void
}) {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const { options, role: filter, status, ascending, roster, invites } =
    memberDirectory(members, invitations, pending, query, params)
  function update(name: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(name, value)
    else next.delete(name)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  function clear() {
    setQuery('')
    if (filter || status !== 'All' || !ascending) setParams(pending ? { tab: 'invitations' } : {}, { replace: true })
  }
  const label = pending ? 'Search by invitee or invitation ID' : 'Search by name or user ID'
  const table = { role, ascending, sort: () => update('sort', ascending ? 'desc' : ''), change: select }
  const count = pending ? invites.length : roster.length
  return <section className="activity-panel member-directory" aria-label={pending ? 'Invitation directory' : 'Member directory'}>
    <div className="event-toolbar member-toolbar">
      <div className="event-filter">
        <Search />
        <input type="search" value={query} aria-label={label} placeholder={label} autoComplete="off"
          spellCheck={false} onChange={e => setQuery(e.target.value)} />
      </div>
      <Button className="member-filter-toggle" aria-label="Filters and sort" aria-expanded={expanded}
        aria-controls="directory-filters" onClick={() => setExpanded(!expanded)}>
        <SlidersHorizontal />{(filter || status !== 'All' || !ascending) && <i aria-label="Filters applied" />}
      </Button>
      <div id="directory-filters" className="member-filters" data-pending={pending} data-expanded={expanded}>
        <div><select aria-label="Filter by role" value={filter} onChange={e => update('role', e.target.value)}>
          <option value="">All roles</option>
          {options.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}
        </select><ChevronDown /></div>
        {!pending && <div><select aria-label="Filter by status" value={status}
          onChange={e => update('status', e.target.value)}>
          <option value="">All statuses</option><option>Active</option><option>Inactive</option>
        </select><ChevronDown /></div>}
        <Button className="member-sort" onClick={table.sort}>
          {pending ? 'Expires' : 'Joined'} {ascending ? 'earliest first' : 'latest first'}
        </Button>
      </div>
    </div>
    <span className="sr-only" role="status">{count} {pending ? 'invitations' : 'members'} shown</span>
    {!count ? <EmptyState title={pending ? 'No matching invitations' : 'No matching members'}>
      <Button onClick={clear}>Clear filters</Button>
    </EmptyState> : pending ? <InvitationTable {...table} invitations={invites} now={now} /> :
      <MemberTable {...table} members={roster} userId={userId} details={member => select({ kind: 'details', member })} />}
  </section>
}

export default function Members() {
  const { project: current, user } = useRouteLoaderData<typeof workspaceLoader>('workspace')!
  const { members } = useLoaderData<typeof membersLoader>()
  const project = current!
  const manager = canManageSetup(project.role)
  const [params] = useSearchParams()
  const pending = manager && params.get('tab') === 'invitations'
  const invitations = useInvitations(project)
  const refresh = useRevalidator()
  const reload = () => void refresh.revalidate()
  const busy = refresh.state !== 'idle' || invitations.loading
  const [selection, select] = useState<Selection | null>(null)
  const close = () => select(null)
  const rows = pending ? invitations.items : members

  return <div className="events-page members-page">
    <header className="overview-heading">
      <h1>Members</h1>
      <div className="overview-actions">
        <Button className="endpoint-refresh" aria-label="Refresh" aria-disabled={busy} onClick={busy ? undefined : reload}>
          <RefreshCw className={busy ? 'spin' : undefined} /><span>Refresh</span>
        </Button>
        {manager && <Button variant="primary" aria-haspopup="dialog" disabled={refresh.state !== 'idle'}
          onClick={() => select({ kind: 'invite' })}><UserPlus />Invite member</Button>}
      </div>
    </header>
    <nav className="member-tabs" aria-label="Project access">
      <Link to="." aria-current={!pending ? 'page' : undefined}>Members <span>{members?.length ?? '—'}</span></Link>
      {manager && <Link to="?tab=invitations" aria-current={pending ? 'page' : undefined}>
        Pending invitations <span>{invitations.items?.length ?? '—'}</span>
      </Link>}
    </nav>
    {pending && invitations.loading && !rows ? <Skeleton label="Loading invitations" /> :
      !rows ? <ErrorState title={pending ? 'Could not load invitations' : 'Could not load members'}>
        {pending && <p>{invitations.error}</p>}
        <Button disabled={busy} onClick={reload}>Try again</Button>
      </ErrorState> : !rows.length ? <EmptyState title={pending ? 'No pending invitations' : 'No members yet'}>
        {manager && <p>Use Invite member to invite a registered user to this project.</p>}
      </EmptyState> :
        <Directory key={pending ? 'invitations' : 'members'} members={members ?? []}
          invitations={invitations.items ?? []} pending={pending} now={invitations.now}
          role={project.role} userId={user.userId} select={select} />}
    {pending && <p className="invitation-note"><Info />Invitations expire after 7 days.</p>}
    {selection?.kind === 'details' ? <MemberDetails member={selection.member} close={close} /> :
      manager && selection && (selection.kind === 'invite' ?
        <OverviewAction project={project} action="Invite member" onClose={close} refresh={reload} /> :
        <MemberDialog change={selection} project={project} now={invitations.now} close={close} refresh={reload} />)}
  </div>
}
