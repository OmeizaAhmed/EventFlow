import { Link } from 'react-router-dom'
import {
  Activity, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, Folder, Inbox,
  KeyRound, Layers, LifeBuoy, Link2, Menu, Plug, Radio, Rocket, Search, TriangleAlert, Users, Webhook,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { ThemeSwitcher } from '../ThemeSwitcher'
import { hasSessionHint } from '../../api/client'
import { docsPath, guideShortcut } from '../../documentation'
import type { Guide } from '../../documentation'
import { guides, topicGroups } from '../../content/docs'
import { projectBase } from '../../api/overview'
import type { Project } from '../../api/client'
import { useToast } from '../toast-context'

const icons: Record<string, LucideIcon> = {
  introduction: BookOpen, quickstart: Rocket, concepts: Layers, projects: Folder, 'api-keys': KeyRound,
  endpoints: Webhook, subscriptions: Radio, events: Activity, deliveries: Inbox, 'dead-letters': TriangleAlert,
  team: Users, 'publishing-events': Plug, troubleshooting: LifeBuoy,
}

type Navigation = { guide?: Guide, projectId?: string, close?: () => void }

export function DocsHeader({ guide, projectId, open }: Navigation & {
  open: (panel: 'topics' | 'sections' | 'search') => void
}) {
  return <header className="docs-header">
    <div className="docs-toolbar">
      <div className="docs-brand">
        <Link className="wordmark" to={docsPath('', projectId)}>EventFlow</Link>
        <span>Documentation</span>
      </div>
      <button type="button" className="docs-search-trigger" aria-label="Search documentation"
        aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" onClick={() => open('search')}>
        <Search /><span>Search documentation</span><kbd>Ctrl K</kbd>
      </button>
      <div className="docs-tools">
        <ThemeSwitcher />
        <Link to={projectId ? projectBase(projectId) : hasSessionHint() ? '/projects' : '/login'}
          className="button primary">Dashboard <ArrowUpRight /></Link>
      </div>
    </div>
    <div className="docs-compact">
      <button type="button" aria-haspopup="dialog" onClick={() => open('topics')}><Menu />Documentation</button>
      {guide && <button type="button" aria-haspopup="dialog" onClick={() => open('sections')}>On this page<ChevronDown /></button>}
    </div>
  </header>
}

export function Topics({ guide, projectId, close }: Navigation) {
  return <nav className="docs-topics" aria-label="Documentation">
    {topicGroups.map(group => <section key={group.title}>
      <h2>{group.title}</h2>
      {group.articles.map(article => {
        const Icon = icons[article.slug] ?? BookOpen
        return <Link key={article.slug} to={docsPath(article.slug, projectId)} onClick={close}
          aria-current={guide === article ? 'page' : undefined}>
          <Icon aria-hidden="true" />{article.label}
        </Link>
      })}
    </section>)}
  </nav>
}

export function CopyLink({ guide, section, close }: { guide: Guide, section?: Guide['sections'][number], close?: () => void }) {
  const notify = useToast()
  async function copy() {
    close?.()
    try {
      // Shared links should work outside the originating project.
      await navigator.clipboard.writeText(window.location.origin + docsPath(guide.slug, undefined, section?.id))
      notify(section ? 'Section link copied' : 'Page link copied')
    } catch {
      notify('Copy unavailable. Copy the link from your address bar.')
    }
  }
  const label = section ? 'Copy link to ' + section.title : 'Copy page link'
  return <button type="button" className="docs-copy" onClick={copy} aria-label={label} title={label}>
    <Link2 aria-hidden="true" />{!section && <span>Copy page link</span>}
  </button>
}

export function Contents({ guide, active, projectId, project, close }: Navigation & {
  guide: Guide, active: string, project?: Project
}) {
  const shortcut = guideShortcut(guide, project?.role ?? null)
  return <nav aria-label="On this page" className="docs-contents">
    {!close && <h2>On this page</h2>}
    <div>
      {guide.sections.map(section => <Link key={section.id} onClick={close}
        to={docsPath(guide.slug, projectId, section.id)} aria-current={section.id === active ? 'location' : undefined}>
        {section.title}
      </Link>)}
    </div>
    <CopyLink guide={guide} close={close} />
    {project && shortcut && <Link className="docs-shortcut" onClick={close} to={projectBase(project.projectId) + shortcut.path}>
      Open {shortcut.name} <ArrowUpRight />
    </Link>}
  </nav>
}

export function ArticlePager({ guide, projectId }: Navigation & { guide: Guide }) {
  const index = guides.indexOf(guide)
  const previous = guides[index - 1]
  const next = guides[index + 1]
  return <nav className="docs-pager" aria-label="Adjacent articles">
    {previous && <Link to={docsPath(previous.slug, projectId)}>
      <ArrowLeft /><span><small>Previous</small>{previous.label}</span>
    </Link>}
    {next && <Link to={docsPath(next.slug, projectId)}>
      <span><small>Next</small>{next.label}</span><ArrowRight />
    </Link>}
  </nav>
}
