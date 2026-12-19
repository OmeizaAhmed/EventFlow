import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ThemeSwitcher } from './ThemeSwitcher'
import '../auth.css'

function DeliveryPaths() {
  return <div className="auth-art" aria-hidden="true">
    <svg viewBox="0 0 772 941" fill="none" stroke="currentColor" strokeWidth="2.5">
      {/* Extend the tracks past the viewBox so they reach the edges on wide screens. */}
      <path d="M-2000 413H230C400 413 360 160 530 160H2800
               M-2000 426H230C400 426 360 212 530 212H2800
               M-2000 439H230C400 439 360 263 530 263H2800
               M-2000 451H230C400 451 360 319 530 319H2800
               M-2000 464H230C400 464 360 369 530 369H2800
               M-2000 476H2800
               M-2000 489H230C400 489 360 583 530 583H2800
               M-2000 502H230C400 502 360 661 530 661H2800
               M-2000 515H230C400 515 360 713 530 713H2800
               M-2000 527H230C400 527 360 756 530 756H2800
               M-2000 540H230C400 540 360 799 530 799H2800
               M-2000 553H230C400 553 360 836 530 836H2800
               M-2000 565H210C380 565 340 836 530 836" />
      <g fill="currentColor">
        <circle cx="575" cy="160" r="9" />
        <circle cx="642" cy="476" r="9" />
        <circle cx="667" cy="661" r="9" />
      </g>
      <g fill="var(--canvas)" strokeWidth="3.5">
        <circle cx="615" cy="263" r="10" />
        <circle cx="539" cy="583" r="10" />
        <circle cx="684" cy="836" r="10" />
      </g>
    </svg>
  </div>
}

type AccessLayoutProps = { title: string; children: ReactNode; split?: boolean }

export function AccessLayout({ title, children, split = false }: AccessLayoutProps) {
  return <main className={split ? 'auth-page' : 'access-page'}>
    <header>
      <Link to="/" className="wordmark">EventFlow</Link>
      <ThemeSwitcher />
    </header>
    <section className={split ? 'auth-content' : 'access-card'}><h1>{title}</h1>{children}</section>
    {split && <DeliveryPaths />}
  </main>
}
