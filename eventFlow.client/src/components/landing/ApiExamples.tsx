import { Fragment, useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown, CircleCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CopyButton } from '../Activity'
import { useToast } from '../toast-context'
import { curlExample, serverExamples } from '../../content/api-examples'
import { docsPath } from '../../documentation'
import './api-examples.css'

type Step = 'publish' | 'receive'
type Language = 'cURL' | keyof typeof serverExamples

// Only tokenise our static examples. React renders all source as text, including PHP tags.
function highlight(line: string) {
  const parts = line.split(/("(?:[^"\\]|\\.)*"|'[^']*'|\b(?:curl|import|export|from|const|if|else|return|new|throw|await|async|function|class|def|using|var|public|private|static|try|catch)\b)/g)
  return parts.map((part, i) => {
    if (i % 2 === 0) return part
    const string = /^['"]/.test(part) && !/:\s*$/.test(parts[i - 1])
    return <span key={i} className={string ? 'api-string' : 'api-highlight'}>{part}</span>
  })
}

function highlightCurl(line: string) {
  const argument = /^(\s+(?:-H )?)(".+")( \\)$/.exec(line)
  if (!argument) return highlight(line)
  // Keep indentation and the final shell continuation with their text. Allow a
  // soft wrap before the variable or header value without changing the source.
  const [, prefix, quoted, continuation] = argument
  const split = Math.max(quoted.lastIndexOf('$'), quoted.lastIndexOf(' ') + 1)
  return <>
    <span className="api-argument">{prefix}<span className="api-string">{quoted.slice(0, split)}</span></span>
    <wbr />
    <span className="api-argument"><span className="api-string">{quoted.slice(split)}</span>{continuation}</span>
  </>
}

function ExampleSetup({ step, setup }: { step: Step, setup: string }) {
  const publish = step === 'publish'
  return <details className="api-setup">
    <summary>
      <span className="sr-only">Example response and setup instructions. </span>
      <span className="api-highlight"><CircleCheck aria-hidden="true" />{publish ? '202 Accepted' : '204 No Content'}</span>
      <span>{publish ? 'Event queued for delivery' : 'Webhook verified'}</span>
      <span className="api-setup-label"><span>Setup</span><ChevronDown aria-hidden="true" /></span>
    </summary>
    <div>
      {publish ? <p>Set <code>BASE_URL</code> to your API’s HTTPS origin, <code>PROJECT_ID</code> to the project ID
        and <code>EVENTFLOW_KEY</code> to a live project key. Start your receiver first. Publishing can trigger
        real actions. Use a new idempotency key for each new event.</p>
        : <p>Subscribe your HTTPS endpoint at <code>/webhooks/eventflow</code> to <code>order.created</code>.
          Set <code>EVENTFLOW_SIGNING_SECRET</code> to its signing secret. For local testing, forward HTTPS
          requests to port 3000.</p>}
      <p>{setup}</p>
      <Link className="landing-link" to={docsPath('publishing-events', undefined, publish ? 'request' : 'verify-signatures')}>
        {publish ? 'API integration guide' : 'Verify webhook signatures'}<ArrowUpRight aria-hidden="true" />
      </Link>
    </div>
  </details>
}

export function ApiExamples() {
  const [step, setStep] = useState<Step>('publish')
  const [language, setLanguage] = useState<Language>('cURL')
  const source = useRef<HTMLElement>(null)
  const notify = useToast()
  // cURL sends requests only. Preserve the publish choice when previewing a receiver.
  const selected = step === 'receive' && language === 'cURL' ? 'Node.js' : language
  const example = selected === 'cURL' ? curlExample : serverExamples[selected][step]
  const renderLine = selected === 'cURL' ? highlightCurl : highlight
  const label = selected + ' ' + step + ' example'

  function selectForCopy(error: string) {
    if (!error) return
    const selection = window.getSelection()
    if (!selection || !source.current) return notify(error)
    selection.selectAllChildren(source.current)
    notify('Clipboard unavailable. Copy the selected code manually.')
  }

  return <section id="api" className="landing-api" aria-labelledby="api-heading">
    <div className="landing-wrap landing-split">
      <div className="api-intro">
        <h2 id="api-heading" className="landing-heading">Publish with the API</h2>
        <p className="landing-copy">Send an event from your app with a live project key. Switch languages to see how to publish an event or verify a webhook.</p>
        <Link to={docsPath('quickstart')} className="landing-link">Read the quickstart <ArrowUpRight aria-hidden="true" /></Link>
      </div>
      <div className="api-terminal">
        <div className="api-controls">
          <div role="group" aria-label="Example step" className="api-steps">
            {(['publish', 'receive'] as const).map(value =>
              <button key={value} type="button" aria-pressed={step === value} aria-controls="api-example"
                onClick={() => setStep(value)}>{value === 'publish' ? 'Publish' : 'Receive'}</button>)}
          </div>
          <div className="api-tools">
            <label>
              <span className="sr-only">Example language</span>
              <select value={selected} aria-controls="api-example" onChange={event => setLanguage(event.target.value as Language)}>
                {step === 'publish' && <option>cURL</option>}
                {Object.keys(serverExamples).map(name => <option key={name}>{name}</option>)}
              </select>
              <ChevronDown aria-hidden="true" />
            </label>
            <CopyButton value={example.code} label={'Copy ' + label} success="Example copied" onError={selectForCopy} />
          </div>
        </div>
        <pre key={label} id="api-example" tabIndex={0} aria-label={label}>
          <code ref={source}>{example.code.split('\n').map((line, i) =>
            <Fragment key={i}>{i > 0 && '\n'}<span className="api-line">{renderLine(line)}</span></Fragment>)}</code>
        </pre>
        <ExampleSetup step={step} setup={example.setup} />
      </div>
    </div>
  </section>
}
