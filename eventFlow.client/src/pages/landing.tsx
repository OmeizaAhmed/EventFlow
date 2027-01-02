import { useLayoutEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, ArrowUpRight, BookOpen, Menu, Plus, RotateCcw, SquareTerminal, Webhook,
} from 'lucide-react'
import { Drawer } from '../components/Overlay'
import { ThemeSwitcher } from '../components/ThemeSwitcher'
import { ApiExamples } from '../components/landing/ApiExamples'
import { DeliveryDemo } from '../components/landing/DeliveryDemo'
import { RetryExamples } from '../components/landing/RetryExamples'
import { DeliveryPaths } from '../components/landing/FlowArtwork'
import '../landing.css'

const repository = 'https://github.com/OmeizaAhmed/EventFlow'

function Navigation({ close }: { close?: () => void }) {
  return <nav className="landing-nav" aria-label="Main navigation">
    <a href="#workflow" onClick={close}>How it works</a>
    <a href="#use-cases" onClick={close}>Use cases</a>
    <a href="#api" onClick={close}>API examples</a>
    <Link to="/docs" onClick={close}>Docs <ArrowUpRight aria-hidden="true" /></Link>
    {close && <a href="#faq" onClick={close}>Common questions</a>}
  </nav>
}

function GetStarted({ label = 'Get started' }: { label?: string }) {
  return <Link className="button primary landing-button" to="/register">
    {label} <ArrowRight aria-hidden="true" />
  </Link>
}

function Header() {
  const [open, setOpen] = useState(false)
  return <header className="landing-header">
    <div className="landing-wrap">
      <a className="wordmark" href="#top" aria-label="EventFlow home">EventFlow</a>
      <Navigation />
      <div className="landing-tools">
        <ThemeSwitcher />
        <Link className="landing-login" to="/login">Sign in</Link>
        <GetStarted />
        <button className="icon-button landing-menu" type="button" aria-label="Open navigation"
          aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><Menu aria-hidden="true" /></button>
      </div>
    </div>
    {open && <Drawer title="Navigation" onClose={() => setOpen(false)} className="landing-drawer">
      <Navigation close={() => setOpen(false)} />
      <GetStarted />
    </Drawer>}
  </header>
}

function Hero() {
  return <section className="landing-intro landing-wrap" aria-labelledby="landing-title">
    <h1 id="landing-title">Publish once. <span>Trace every webhook.</span></h1>
    <div>
      <p>Send signed webhooks with automatic retries. Inspect each response and replay a failed delivery without resending to other endpoints.</p>
      <div className="landing-actions">
        <GetStarted />
        <Link className="button secondary landing-button" to="/docs">
          <BookOpen aria-hidden="true" /> Read the docs
        </Link>
      </div>
    </div>
  </section>
}

const steps = [
  { icon: SquareTerminal, title: 'Publish an event', text: 'Send JSON to the API with an event type and an idempotency key. Reuse the key if you need to repeat the request.' },
  { icon: Webhook, title: 'Send signed webhooks', text: 'EventFlow signs a separate webhook for each subscribed endpoint. Each delivery has its own retry schedule.' },
  { icon: RotateCcw, title: 'Inspect and replay', text: 'Check the response and duration of each attempt. After a fix, replay the delivery and keep the original history.' },
]

function Workflow() {
  return <section id="workflow" aria-labelledby="workflow-title" className="landing-wrap landing-workflow">
    <h2 className="landing-heading" id="workflow-title">How it works</h2>
    <ol>
      {steps.map(({ icon: Icon, title, text }) => <li key={title}>
        <span className="landing-step-icon"><Icon aria-hidden="true" /></span>
        <h3>{title}</h3>
        <p className="landing-copy">{text}</p>
      </li>)}
    </ol>
  </section>
}

const questions = [
  ['How do I verify a webhook signature?', <>Use the endpoint’s signing secret to verify the <code>EventFlow-Signature</code> header against the timestamp and the original request body. <Link to="/docs/publishing-events#verify-signatures">See the verification example</Link>.</>],
  ['What happens if an endpoint is down?', 'EventFlow retries temporary failures independently. When it runs out of attempts, the delivery moves to dead letters. You can inspect the responses and replay it once the endpoint recovers.'],
  ['What changes when I replay a delivery?', 'A replay creates a new delivery for the same event and endpoint. The original delivery and its attempts stay in your history. Other endpoints receive no new deliveries.'],
  ['Can an endpoint receive the same webhook twice?', <>Yes. A retry or replay may reach a receiver that already processed the event. Use <code>EventFlow-Event-Id</code> to recognize events your service has already handled. A replay has a new delivery ID.</>],
] as const

function Questions() {
  return <section id="faq" className="landing-wrap landing-split landing-faq" aria-labelledby="faq-title">
    <div>
      <h2 id="faq-title" className="landing-heading">Common questions</h2>
      <Link to="/docs" className="landing-link">Browse documentation <ArrowUpRight aria-hidden="true" /></Link>
    </div>
    <div>
      {questions.map(([question, answer]) => <details key={question}>
        <summary>{question}<Plus aria-hidden="true" /></summary>
        <p className="landing-copy">{answer}</p>
      </details>)}
    </div>
  </section>
}

function Closing() {
  return <>
    <section className="landing-close" aria-labelledby="start-title">
      <div className="landing-wrap">
        <h2 id="start-title" className="landing-heading">Send your first webhook.</h2>
        <div className="landing-actions">
          <GetStarted label="Create account" />
          <a className="landing-link" href={repository + '#run-locally'}>Run locally <ArrowUpRight aria-hidden="true" /></a>
        </div>
        <DeliveryPaths />
      </div>
    </section>
    <footer className="landing-wrap landing-footer">
      <a href="#top" className="wordmark" aria-label="Back to top">EventFlow</a>
      <nav aria-label="Footer">
        <Link to="/docs">Documentation</Link>
        <a href="#api">API examples</a>
        <a href="#faq">FAQ</a>
        <a href={repository}>View on GitHub <ArrowUpRight aria-hidden="true" /></a>
      </nav>
    </footer>
  </>
}

export function Component() {
  useLayoutEffect(() => {
    const previous = document.title
    document.title = 'EventFlow · Publish events and trace every webhook'
    // The route loads lazily, so the initial fragment may precede its target.
    const target = document.getElementById(window.location.hash.slice(1))
    if (target) target.scrollIntoView()
    else window.scrollTo(0, 0)
    return () => { document.title = previous }
  }, [])

  return <div id="top" className="landing-page">
    <meta name="description" content="Send signed webhooks with EventFlow. Trace delivery attempts, inspect HTTP responses, and replay a failed webhook without resending it to other endpoints." />
    <a className="skip" href="#main">Skip to content</a>
    <Header />
    <main id="main" tabIndex={-1}>
      <Hero />
      <DeliveryDemo />
      <Workflow />
      <RetryExamples />
      <ApiExamples />
      <Questions />
    </main>
    <Closing />
  </div>
}
