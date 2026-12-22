import { Fragment } from 'react'
import { ArrowDown, ArrowUp, ArrowUpRight, Ban, Clock3, KeyRound, RefreshCw } from 'lucide-react'
import type { ApiKey } from '../api/keys'
import { graceRemaining, keyDate, keyStatus, keyTime } from '../key-directory'
import { CopyButton } from './Activity'
import type { KeyAction } from './ApiKeyDialog'
import { Drawer } from './Overlay'
import { RowActions } from './RowActions'

function KeyStatus({ status }: { status: ReturnType<typeof keyStatus> }) {
  return <span className="badge key-status" data-state={status}>
    {status === 'Grace period' ? <Clock3 /> : <i />}{status}
  </span>
}

function KeyDate({ value, exact }: { value: string; exact?: boolean }) {
  const date = new Date(value)
  return <time dateTime={value}>{keyDate.format(date)}{exact && <span> {keyTime.format(date)}</span>}</time>
}

export function KeyDetails({ item, now, close }: { item: ApiKey; now: number; close: () => void }) {
  const status = keyStatus(item, now)
  return <Drawer title="API key details" onClose={close}>
    <dl className="key-metadata">
      <dt>Key prefix</dt>
      <dd><code>{item.keyPrefix}</code>
        <CopyButton value={item.keyPrefix} label="Copy prefix" success="Prefix copied" /></dd>
      <dt>Type</dt><dd>{item.isLive ? 'Live' : 'Test'}</dd>
      <dt>Status</dt><dd><KeyStatus status={status} /></dd>
      <dt>Created</dt><dd><KeyDate value={item.createdAt} exact /></dd>
      {item.revokedAt && <>
        <dt>{status === 'Revoked' ? 'Revoked' : 'Scheduled revocation'}</dt>
        <dd><KeyDate value={item.revokedAt} exact /></dd>
      </>}
      <dt>Key ID</dt>
      <dd><code>{item.apiKeyId}</code>
        <CopyButton value={item.apiKeyId} label="Copy key ID" success="Key ID copied" /></dd>
      <dt>Project ID</dt>
      <dd><code>{item.projectId}</code>
        <CopyButton value={item.projectId} label="Copy project ID" success="Project ID copied" /></dd>
    </dl>
  </Drawer>
}

type Props = {
  rows: ApiKey[]
  active: boolean
  ascending: boolean
  sort: () => void
  now: number
  select: (action: KeyAction | { kind: 'Details'; key: ApiKey }) => void
}

export function ApiKeyTable({ rows, active, ascending, sort, now, select }: Props) {
  return <table className="key-table">
    <caption className="sr-only">Project API keys</caption>
    <thead><tr>
      <th scope="col">Key prefix</th>
      <th scope="col">Type</th>
      <th scope="col">Status</th>
      <th scope="col" aria-sort={ascending ? 'ascending' : 'descending'}>
        <button type="button" onClick={sort}>Created {ascending ? <ArrowUp /> : <ArrowDown />}</button>
      </th>
      <th scope="col">Revocation</th>
      <th scope="col"><span className="sr-only">Actions</span></th>
    </tr></thead>
    <tbody>{rows.map(item => {
      const status = keyStatus(item, now)
      const grace = status === 'Grace period'
      return <Fragment key={item.apiKeyId}>
        <tr className={grace ? 'key-row key-grace' : 'key-row'}>
          <td><div className="key-prefix"><KeyRound /><code>{item.keyPrefix}</code></div></td>
          <td><span className={item.isLive ? 'key-type live' : 'key-type'}>{item.isLive ? 'Live' : 'Test'}</span></td>
          <td><KeyStatus status={status} /></td>
          <td><KeyDate value={item.createdAt} /></td>
          <td>{item.revokedAt ? <>
            <span>{grace ? 'Revokes' : 'Revoked'} </span><KeyDate value={item.revokedAt} exact={grace} />
          </> : '—'}</td>
          <td><div className="key-links">
            <button type="button" className="event-details-link" aria-label={'Details for ' + item.keyPrefix}
              aria-haspopup="dialog" onClick={() => select({ kind: 'Details', key: item })}>
              Details <ArrowUpRight />
            </button>
            {status !== 'Revoked' && <RowActions name={item.keyPrefix} actions={[
              ...active && !grace ? [{ label: 'Rotate', icon: <RefreshCw />, run: () => select({ kind: 'Rotate', key: item }) }] : [],
              { label: 'Revoke', icon: <Ban />, danger: true, run: () => select({ kind: 'Revoke', key: item }) },
            ]} />}
          </div></td>
        </tr>
        {grace && item.revokedAt && <tr className="key-warning"><td colSpan={6}>
          <div><Clock3 /><p>
            <span>Revokes <KeyDate value={item.revokedAt} exact /></span>
            Update integrations within {graceRemaining(item.revokedAt, now)}.
          </p></div>
        </td></tr>}
      </Fragment>
    })}</tbody>
  </table>
}
