import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  ChevronDown, ChevronRight, CirclePlay, Clock3, CreditCard, Headphones, Package,
  ShoppingCart, SkipForward, TriangleAlert, UserPlus, Zap,
} from 'lucide-react'
import { StatusBadge } from '../Feedback'
import { demoLimit, retryExamples, retrySnapshot } from './retry-simulation'
import './retry-examples.css'

const icons = {
  'New orders': ShoppingCart, 'Failed payments': CreditCard, 'Stock updates': Package,
  'New users': UserPlus, 'Support tickets': Headphones,
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
function subscribeToMotion(onChange: () => void) {
  reducedMotion.addEventListener('change', onChange)
  return () => reducedMotion.removeEventListener('change', onChange)
}

function UseCasePicker({ index, choose }: { index: number, choose: (index: number) => void }) {
  const SelectedIcon = icons[retryExamples[index].label]
  return <>
    <div className="retry-choices" role="group" aria-label="Choose a use case">
      {retryExamples.map(({ label, event }, i) => {
        const Icon = icons[label]
        return <button key={event} type="button" aria-pressed={index === i} aria-controls="retry-results"
          onClick={() => choose(i)}>
          <Icon aria-hidden="true" />{label}
          {index === i && <ChevronRight aria-hidden="true" />}
        </button>
      })}
    </div>
    <label className="retry-select">
      <SelectedIcon aria-hidden="true" />
      <select aria-label="Choose a use case" aria-controls="retry-results" value={retryExamples[index].event}
        onChange={e => choose(e.target.selectedIndex)}>
        {retryExamples.map(({ event, label }) => <option key={event} value={event}>{label}</option>)}
      </select>
      <ChevronDown aria-hidden="true" />
    </label>
  </>
}

export function RetryExamples() {
  const manual = useSyncExternalStore(subscribeToMotion, () => reducedMotion.matches)
  const [index, setIndex] = useState(() => retryExamples.findIndex(item => item.event === 'user.registered'))
  const [attempt, setAttempt] = useState(demoLimit)
  const example = retryExamples[index]
  const { rows, waiting, deadLetters } = retrySnapshot(example, attempt)
  const finished = attempt === demoLimit
  const ActionIcon = finished ? CirclePlay : SkipForward

  useEffect(() => {
    if (manual || finished) return
    const timer = window.setTimeout(() => setAttempt(attempt + 1), attempt === 0 ? 600 : 1500)
    return () => window.clearTimeout(timer)
  }, [index, attempt, finished, manual])

  function choose(nextIndex: number) {
    setIndex(nextIndex)
    setAttempt(manual ? demoLimit : 0)
  }

  function play() {
    if (manual) setAttempt(finished ? 1 : attempt + 1)
    else setAttempt(finished ? 0 : demoLimit)
  }

  return <section className="landing-retries" id="use-cases" aria-labelledby="retry-title">
    <div className="landing-wrap landing-split retry-layout">
      <div>
        <h2 className="landing-heading" id="retry-title">Retries in action</h2>
        <p className="landing-copy">Pick a use case to see which endpoints recover and which still need attention.</p>
        <UseCasePicker index={index} choose={choose} />
      </div>
      <div className="retry-panel" id="retry-results">
        <div className="retry-toolbar">
          <div><Zap aria-hidden="true" /><code>{example.event}</code><span>Sample event</span></div>
          <button className="button secondary" type="button" onClick={play}>
            <ActionIcon aria-hidden="true" />
            {manual ? (finished ? 'Step through' : 'Next attempt') : (finished ? 'Play again' : 'Skip animation')}
          </button>
        </div>
        <table aria-label={example.label + ' sample deliveries'}>
          <thead><tr>
            <th scope="col">Endpoint</th><th scope="col">HTTP responses</th><th scope="col">Status</th>
          </tr></thead>
          <tbody>
            {rows.map(row => <tr key={row.name}>
              <th scope="row">{row.name}<span>{row.detail}</span></th>
              <td>
                <ol className="retry-history" aria-label="HTTP responses">
                  {row.history.map((code, i) => <li key={i}>
                    <span className="sr-only">Attempt {i + 1}, HTTP </span>
                    <code data-success={code === 200}>{code}</code>
                  </li>)}
                </ol>
                {!row.history.length && '—'}
              </td>
              <td><StatusBadge status={row.status} /></td>
            </tr>)}
          </tbody>
        </table>
        <div className="retry-summary" role="status" aria-atomic="true">
          <span className="sr-only">{example.label}. {attempt ? 'Attempt ' + attempt : 'Queued'}.</span>
          <span><Clock3 aria-hidden="true" />{waiting} waiting to retry</span>
          <span data-alert={deadLetters > 0}>
            <TriangleAlert aria-hidden="true" />{deadLetters} {deadLetters === 1 ? 'dead letter' : 'dead letters'}
          </span>
          <span>Demo limit of {demoLimit} attempts</span>
        </div>
      </div>
    </div>
  </section>
}
