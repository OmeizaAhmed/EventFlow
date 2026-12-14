import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ThemeSwitcher } from './ThemeSwitcher'

export function AccessLayout({ title, children }: { title: string; children: ReactNode }) {
  return <main className="access-page">
    <header><Link to="/" className="wordmark">EventFlow</Link><ThemeSwitcher /></header>
    <section className="access-card"><h1>{title}</h1>{children}</section>
  </main>
}
