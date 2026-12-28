import { Link } from 'react-router-dom'
import { ArrowRight, ChevronRight, CodeXml, Info, Lightbulb, TriangleAlert, Webhook } from 'lucide-react'
import { CopyButton } from '../Activity'
import { docsPath } from '../../documentation'
import type { Guide, GuideSection } from '../../documentation'
import { findGuide, topicGroups } from '../../content/docs'
import { ArticlePager, CopyLink } from './DocsNavigation'

function Text({ value }: { value: string }) {
  // Only two inline styles are supported. All content stays React text.
  return value.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>
    return part
  })
}

function FlowDiagram() {
  return <figure className="docs-flow" role="img"
    aria-label="Your app publishes order.created to EventFlow. EventFlow sends an HTTP POST to your endpoint.">
    <div><span className="docs-app"><CodeXml /></span>Your app</div>
    <div className="docs-arrow"><code>order.created</code><ArrowRight /></div>
    <div><span className="docs-mark" />EventFlow</div>
    <div className="docs-arrow"><code>HTTP POST</code><ArrowRight /></div>
    <div><Webhook />Your endpoint</div>
  </figure>
}

// Examples are static JSON and JavaScript snippets. Highlight tokens without converting source to HTML.
function CodeBlock({ example }: { example: NonNullable<GuideSection['example']> }) {
  const { code, language } = example
  const parts = code.split(/("(?:[^"\\]|\\.)*"|'[^'\n]*'|\b(?:export|async|function|return|const|throw|new|if|false|import|from|await|\d+)\b)/g)
  return <div className="docs-example">
    <header><span>{language}</span><CopyButton value={code} label={'Copy ' + language + ' example'} success="Example copied" /></header>
    <pre tabIndex={0} aria-label={language + ' example'}><code>{parts.map((part, i) => {
      if (i % 2 === 0) return part
      const kind = /^['"]/.test(part) ? (parts[i + 1]?.startsWith(':') ? 'key' : 'string') : 'literal'
      return <span key={i} className={'json-' + kind}>{part}</span>
    })}</code></pre>
  </div>
}

const icons = { info: Info, tip: Lightbulb, warning: TriangleAlert }

function SectionContent({ section, projectId }: { section: GuideSection, projectId?: string }) {
  const { body, example, note, illustration, related } = section
  const Icon = note && icons[note.kind]
  const next = related && findGuide(related)
  return <>
    {body.split('\n').map(line => <p key={line}><Text value={line} /></p>)}
    {example && <CodeBlock example={example} />}
    {note && Icon && <aside className={'docs-note ' + note.kind}>
      <Icon aria-hidden="true" /><p>{note.kind === 'warning' && <strong>Warning. </strong>}<Text value={note.text} /></p>
    </aside>}
    {illustration && <figure className={'docs-illustration ' + illustration.file}>
      {['light', 'dark'].map(theme => {
        const src = '/images/documentation/' + illustration.file + '-' + theme + '.png'
        return <a key={theme} className={'docs-' + theme} href={src} target="_blank" rel="noreferrer">
          <img loading="lazy" width={illustration.file === 'publish' ? 880 : 1644}
            height={illustration.file === 'publish' ? 1092 : 526} src={src} alt={illustration.alt} />
          <span className="sr-only">Open full-size image in a new tab</span>
        </a>
      })}
      <figcaption>{illustration.caption}</figcaption>
    </figure>}
    {next && <Link className="docs-related" to={docsPath(next.slug, projectId)}>{next.title}<ArrowRight /></Link>}
  </>
}

export function Article({ guide, projectId }: { guide: Guide, projectId?: string }) {
  const group = topicGroups.find(item => item.articles.includes(guide))!
  return <article className="docs-article">
    <div className="docs-crumb">
      <nav aria-label="Breadcrumb">
        <Link to={docsPath(group.articles[0].slug, projectId)}>{group.title}</Link>
        <ChevronRight aria-hidden="true" /><span aria-current="page">{guide.label}</span>
      </nav>
      <CopyLink guide={guide} />
    </div>
    <h1 tabIndex={-1}>{guide.title}</h1>
    <p className="docs-summary">{guide.summary}</p>
    {guide.diagram && <FlowDiagram />}
    <div className={guide.numbered ? 'docs-sections numbered' : 'docs-sections'}>
      {guide.sections.map((section, i) => <section key={section.id} aria-labelledby={section.id}>
        <div className="docs-section-title">
          <h2 tabIndex={-1} id={section.id}>
            {guide.numbered && <span className="docs-number">{i + 1}</span>}
            {section.title}
          </h2>
          <CopyLink guide={guide} section={section} />
        </div>
        <SectionContent section={section} projectId={projectId} />
      </section>)}
    </div>
    <ArticlePager guide={guide} projectId={projectId} />
  </article>
}
