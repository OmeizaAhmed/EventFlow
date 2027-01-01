import { Fragment, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import type { Attempt, Delivery, Page } from '../api/overview'
import { attemptTime, timestamp } from '../delivery-details'
import { CopyButton, CopyId, Pager } from './Activity'
import { Button } from './Controls'
import { StatusBadge } from './Feedback'

// Preserve the receiver's exact response, including whitespace. Never render HTML.
export function ResponseText({ body }: { body: string }) {
  if (body.length > 32000) return body
  try {
    JSON.parse(body)
  } catch {
    return body
  }
  const parts = []
  let start = 0
  for (const token of body.matchAll(/"(?:[^"\\]|\\.)*"|[-\d.eE+]+|true|false|null/g)) {
    const end = token.index + token[0].length
    const kind = !token[0].startsWith('"') ? 'literal' : /^\s*:/.test(body.slice(end)) ? 'key' : 'string'
    parts.push(body.slice(start, token.index), <span key={end} className={'json-' + kind}>{token[0]}</span>)
    start = end
  }
  return <>{parts}{body.slice(start)}</>
}

function AttemptDetails({ attempt }: { attempt: Attempt }) {
  const body = attempt.responseBody
  return <div className="attempt-details">
    <dl>
      <dt>Attempt ID</dt>
      <dd><CopyId value={attempt.deliveryAttemptId} /></dd>
      {attempt.errorMessage && <><dt>Error</dt><dd><code>{attempt.errorMessage}</code></dd></>}
    </dl>
    <div className="attempt-response">
      <div>Response body
        {body && <CopyButton value={body} label="Copy response body" success="Response copied" />}
      </div>
      {body ? <pre tabIndex={0} className="payload-code" aria-label="Response body">
        <ResponseText body={body} />
      </pre> : <p>No response body recorded.</p>}
    </div>
  </div>
}

function AttemptTable({ items, delivery }: { items: Attempt[]; delivery: Delivery }) {
  const [selected, setSelected] = useState<string | null>()
  const last = items.at(-1)
  const expandLast = ['Failed', 'DeadLetter'].includes(delivery.status) &&
    last?.attemptNumber === delivery.attemptCount && !last.succeeded
  const expanded = selected === undefined && expandLast ? last?.deliveryAttemptId : selected
  return <table className="attempt-table">
    <caption className="sr-only">Delivery attempts in chronological order</caption>
    <thead><tr>
      {['Attempt', 'Time (UTC)', 'HTTP status', 'Duration', 'Outcome'].map(label =>
        <th scope="col" key={label}>{label}</th>)}
    </tr></thead>
    <tbody>{items.map(attempt => {
      const id = attempt.deliveryAttemptId
      const open = id === expanded
      const time = timestamp.format(new Date(attempt.attemptedAt))
      return <Fragment key={id}>
        <tr className={open ? 'attempt-row expanded' : 'attempt-row'}>
          <td><button type="button" aria-expanded={open} aria-controls={'attempt-' + id}
            aria-label={'Attempt #' + attempt.attemptNumber} onClick={() => setSelected(open ? null : id)}>
            {open ? <ChevronDown /> : <ChevronRight />}
            <span><span className="attempt-mobile">Attempt </span>#{attempt.attemptNumber}</span>
          </button></td>
          <td><time dateTime={attempt.attemptedAt} aria-label={time} title={time}>
            {attemptTime(attempt.attemptedAt, delivery.createdAt)}<span className="attempt-mobile"> UTC</span>
          </time></td>
          <td>{attempt.httpStatusCode === null ? 'No response' :
            <><span className="attempt-mobile">HTTP </span>{attempt.httpStatusCode}</>}</td>
          <td>{attempt.durationMilliseconds.toLocaleString()} ms</td>
          <td><StatusBadge status={attempt.succeeded ? 'Delivered' : 'Failed'} /></td>
        </tr>
        <tr hidden={!open} id={'attempt-' + id}>
          <td colSpan={5}>{open && <AttemptDetails attempt={attempt} />}</td>
        </tr>
      </Fragment>
    })}</tbody>
  </table>
}

type Props = { delivery: Delivery; attempts: Page<Attempt> | null; busy: boolean; reload: () => void }

export function AttemptHistory({ delivery, attempts, busy, reload }: Props) {
  const { state } = useLocation()
  return <section className="activity-panel attempt-history" aria-labelledby="attempt-heading">
    <header>
      <h2 id="attempt-heading">Attempt history</h2>
      <span className="event-count">{(attempts?.totalCount ?? delivery.attemptCount).toLocaleString()}</span>
    </header>
    {!attempts ? <p role="alert" className="read-error">
      Could not load attempts. <Button disabled={busy} onClick={reload}>Try again</Button>
    </p> : attempts.items.length ? <>
      <AttemptTable key={attempts.page} items={attempts.items} delivery={delivery} />
      <Pager data={attempts} />
    </> : attempts.page > 1 ? <p>No attempts on this page. <Link to="?page=1" state={state}>Go to first page</Link></p>
      : <p>No attempts recorded yet.</p>}
  </section>
}
