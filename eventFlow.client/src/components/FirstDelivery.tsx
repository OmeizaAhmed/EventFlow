import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowUpRight, BookOpen, Check, KeyRound, Lock, Plus, Send, Webhook } from 'lucide-react'
import { ApiError } from '../api/client'
import type { Project } from '../api/client'
import { hasLiveKey } from '../api/keys'
import { hasSubscription, projectBase } from '../api/overview'
import type { Endpoint } from '../api/overview'
import { canManageSetup, nextSetupStep } from '../overview-model'
import { Button } from './Controls'
import { docsPath } from '../documentation'
import type { Action } from './OverviewAction'

export function IntegrationGuide({ projectId }: { projectId: string }) {
  return <a className="integration-guide" href={docsPath('quickstart', projectId)} target="_blank" rel="noreferrer"
    aria-label="Integration guide (opens in a new tab)">
    <BookOpen />Integration guide<ArrowUpRight />
  </a>
}

type Props = {
  project: Project
  endpoints: Endpoint[] | null
  published: boolean
  open: (action: Action) => void
  refresh: () => void
}

function Locked({ children }: { children: ReactNode }) {
  return <span className="locked-step"><Lock />{children}</span>
}

export function FirstDelivery({ project, endpoints, published, open, refresh }: Props) {
  const manage = canManageSetup(project.role)
  const id = project.projectId
  const navigate = useNavigate()
  const [checks, setChecks] = useState<{ liveKey?: boolean; subscription?: boolean }>()
  const endpoint = endpoints?.some(item => item.isActive)
  const heading = useRef<HTMLHeadingElement>(null)
  const { hash } = useLocation()
  useEffect(() => {
    if (hash === '#setup-heading') {
      heading.current?.focus({ preventScroll: true })
      heading.current?.scrollIntoView({ block: 'start' })
    }
  }, [hash])

  // The parent route supplies the current role. Never request manager-only data for other roles.
  useEffect(() => {
    if (!manage) return
    const controller = new AbortController()
    const { signal } = controller
    Promise.allSettled([
      hasLiveKey(id, signal),
      endpoints && hasSubscription(id, endpoints, signal),
    ]).then(([key, subscription]) => {
      if (signal.aborted) return
      if ([key, subscription].some(check => check.status === 'rejected'
        && check.reason instanceof ApiError && check.reason.status === 401)) {
        void navigate('/login?returnTo=' + encodeURIComponent(location.pathname + location.hash))
        return
      }
      setChecks({
        liveKey: key.status === 'fulfilled' ? key.value : undefined,
        subscription: subscription.status === 'fulfilled' ? subscription.value ?? undefined : undefined,
      })
    })
    return () => controller.abort()
  }, [id, endpoints, manage, navigate])

  const liveKey = manage ? checks?.liveKey : undefined
  const subscription = manage && endpoint ? checks?.subscription : undefined
  const loading = manage && !checks
  const unavailable = manage && !loading && (liveKey === undefined || (endpoint && subscription === undefined))
  const next = nextSetupStep({ liveKey, endpoint, subscription, published }, manage)
  const manager = <Locked>Ask a project manager</Locked>
  const checkStatus = <span className="muted">{loading ? 'Checking…' : 'Status unavailable'}</span>
  const button = (step: string, action: Action, icon: ReactNode, label: string = action) =>
    <Button variant={next === step ? 'primary' : 'secondary'} onClick={() => open(action)}>
      {icon}{label}
    </Button>
  const steps = [
    {
      id: 'key', title: 'Generate an API key', detail: 'Use a live key to publish events.',
      done: liveKey, completedAction: button('key', 'Generate API key', <KeyRound />, 'Generate another key'),
      action: !manage ? manager : liveKey === undefined ? checkStatus
        : button('key', 'Generate API key', <KeyRound />),
    },
    {
      id: 'endpoint', title: 'Add an endpoint', detail: 'Register the URL that will receive webhooks.',
      done: endpoint, action: !manage ? manager : endpoint === undefined ? checkStatus
        : button('endpoint', 'Add endpoint', <Plus />),
    },
    {
      id: 'subscription', title: 'Subscribe to an event type', detail: 'Choose which events your endpoint receives.',
      done: subscription, action: !manage ? manager : endpoint === false ? <Locked>Requires endpoint</Locked>
        : subscription === undefined ? checkStatus : button('subscription', 'Subscribe endpoint', <Webhook />),
    },
    {
      id: 'publish', title: 'Publish an event', detail: 'Send a JSON payload with a matching event type.',
      done: published, action: !project.isActive ? <Locked>Project inactive</Locked>
        : liveKey === false ? <Locked>Requires live key</Locked> : button('publish', 'Publish event', <Send />),
    },
    {
      id: 'verify', title: 'Verify delivery', detail: 'Check the response from your endpoint.',
      done: false, action: published
        ? <Link to={projectBase(id) + '/deliveries'}>View deliveries <ArrowUpRight /></Link>
        : <Locked>Awaiting event</Locked>,
    },
  ]
  return <section className="panel first-delivery" aria-labelledby="setup-heading">
    <header><h2 ref={heading} tabIndex={-1} id="setup-heading">Set up your first delivery</h2><IntegrationGuide projectId={id} /></header>
    <p>Follow these steps to send your first webhook.</p>
    {unavailable && <div className="read-error" role="status">
      Some setup details are unavailable. <Button onClick={refresh}>Try again</Button>
    </div>}
    <ol aria-busy={loading}>
      {steps.map((step, index) => (
        <li key={step.id} aria-current={next === step.id ? 'step' : undefined}>
          <span className="step-number" aria-hidden="true">{step.done ? <Check /> : index + 1}</span>
          <div><h3>{step.title}</h3><p>{step.detail}</p></div>
          {step.done ? step.completedAction
            ? <div><span className="sr-only">Complete</span>{step.completedAction}</div>
            : <span className="step-done">Complete</span>
            : step.action}
        </li>
      ))}
    </ol>
  </section>
}
