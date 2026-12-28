import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { ApiError, hasSessionHint } from '../api/client'
import type { Project } from '../api/client'
import { getProject } from '../api/projects'
import { Drawer } from '../components/Overlay'
import { Article } from '../components/documentation/Article'
import { Contents, DocsHeader, Topics } from '../components/documentation/DocsNavigation'
import { DocsSearch } from '../components/documentation/DocsSearch'
import { findGuide } from '../content/docs'
import { docsPath, projectContext } from '../documentation'
import type { Guide } from '../documentation'
import '../documentation.css'

// Documentation is public. Only resolve dashboard shortcuts for an existing project session.
function useDocsProject(id?: string) {
  const [result, setResult] = useState<{ id: string, project?: Project, error?: boolean }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!id || !hasSessionHint()) return
    const controller = new AbortController()
    const { signal } = controller
    getProject(id, signal).then(project => {
      if (!signal.aborted) setResult({ id, project })
    }).catch(error => {
      if (signal.aborted) return
      const denied = error instanceof ApiError && [401, 403, 404].includes(error.status)
      setResult({ id, error: !denied })
    })
    return () => controller.abort()
  }, [id, attempt])
  const current = result?.id === id ? result : undefined
  function tryAgain() {
    setResult(undefined)
    retry(value => value + 1)
  }
  return { project: current?.project, error: current?.error, retry: tryAgain }
}

function useArticlePosition(guide?: Guide) {
  const { hash, key } = useLocation()
  const [active, setActive] = useState('')
  const main = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const article = main.current!
    const header = document.querySelector<HTMLElement>('.docs-header')!
    const headings = Array.from(article.querySelectorAll<HTMLElement>('h2[id]'))
    const target = headings.find(item => '#' + item.id === hash)
    if (target) target.scrollIntoView({ block: 'start' })
    else window.scrollTo(0, 0)
    // Keep the skip link first in the tab order on an initial page visit.
    if (target || key !== 'default') {
      const focus = target ?? article.querySelector('h1')
      focus?.focus({ preventScroll: true })
    }

    function track() {
      const top = Math.max(0, header.getBoundingClientRect().bottom) + 32
      let current = headings.findLast(item => item.getBoundingClientRect().top <= top) ?? headings.at(0)
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1) {
        // Short sections near the end cannot always reach the top of the viewport.
        if (target && target.getBoundingClientRect().top >= top - 32) current = target
        else if (window.scrollY > 0) current = headings.at(-1)
      }
      setActive(current?.id ?? '')
    }
    const observer = new ResizeObserver(track)
    observer.observe(article)
    observer.observe(header)
    window.addEventListener('scroll', track, { passive: true })
    window.addEventListener('resize', track)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', track)
      window.removeEventListener('resize', track)
    }
  }, [guide, hash, key])

  return { main, active: active || guide?.sections[0]?.id || '' }
}

export function Component() {
  const slug = useParams()['*'] ?? ''
  const guide = findGuide(slug)
  const [params] = useSearchParams()
  const projectId = projectContext(params.get('project'))
  const { project, error, retry } = useDocsProject(projectId)
  const { main, active } = useArticlePosition(guide)
  const [panel, open] = useState<'topics' | 'sections' | 'search' | null>(null)
  const close = () => open(null)
  useEffect(() => {
    const previous = document.title
    document.title = (guide?.title ?? 'Page not found') + ' · EventFlow Documentation'
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        open('search')
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => {
      document.title = previous
      window.removeEventListener('keydown', shortcut)
    }
  }, [guide])

  return <div className="docs">
    <a className="skip" href="#article">Skip to article</a>
    <DocsHeader guide={guide} projectId={project?.projectId} open={open} />
    <div className="docs-layout">
      <aside className="docs-sidebar"><Topics guide={guide} projectId={projectId} /></aside>
      <main id="article" ref={main} tabIndex={-1}>
        {error && <p className="docs-error" role="status">Project shortcuts unavailable. <button onClick={retry}>Try again</button></p>}
        {guide ? <Article guide={guide} projectId={projectId} /> : <div className="docs-missing">
          <h1 tabIndex={-1}>Guide not found</h1>
          <p>This page is unavailable. Search the documentation or start with the Quickstart.</p>
          <Link to={docsPath('quickstart', projectId)}>Send your first webhook</Link>
        </div>}
      </main>
      {guide && <aside className="docs-right">
        <Contents guide={guide} active={active} projectId={projectId} project={project} />
      </aside>}
    </div>
    {panel === 'topics' && <Drawer title="Documentation" onClose={close} className="docs-drawer">
      <Topics guide={guide} projectId={projectId} close={close} />
    </Drawer>}
    {panel === 'sections' && guide && <Drawer title="On this page" onClose={close} className="docs-drawer">
      <Contents guide={guide} active={active} projectId={projectId} project={project} close={close} />
    </Drawer>}
    {panel === 'search' && <DocsSearch projectId={projectId} close={close} />}
  </div>
}
