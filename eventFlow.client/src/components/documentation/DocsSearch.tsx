import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Search, X } from 'lucide-react'
import { Modal } from '../Overlay'
import { guideIndex } from '../../content/docs'
import { docsPath, searchGuides } from '../../documentation'

export function DocsSearch({ projectId, close }: { projectId?: string, close: () => void }) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const results = searchGuides(guideIndex, query)

  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => {
    document.getElementById('guide-result-' + selected)?.scrollIntoView({ block: 'nearest' })
  }, [selected, query])

  function change(value: string) {
    setQuery(value)
    setSelected(0)
  }
  function choose(index: number) {
    const { guide, section } = results[index]
    close()
    void navigate(docsPath(guide.slug, projectId, section?.id))
  }
  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (!results.length || event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      choose(selected)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setSelected((selected + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length)
    }
  }
  return <Modal title="Search documentation" onClose={close} className="docs-search">
    <div className="docs-query">
      <Search aria-hidden="true" />
      <input ref={input} role="combobox" aria-label="Search articles and sections" autoComplete="off"
        aria-expanded="true" aria-autocomplete="list" aria-controls="guide-results" spellCheck={false}
        aria-activedescendant={results.length ? 'guide-result-' + selected : undefined}
        placeholder="Search articles and sections" value={query} onKeyDown={handleKey}
        onChange={event => change(event.target.value)} />
      {query && <button type="button" aria-label="Clear search" className="icon-button"
        onClick={() => { change(''); input.current?.focus() }}><X /></button>}
    </div>
    <p role="status" className={results.length ? 'sr-only' : 'muted'}>{results.length ?
      results.length + ' results' : 'No matching guides. Try “API key”, “retry” or “signature”.'}</p>
    <ul id="guide-results" role="listbox" aria-label="Documentation results">
      {results.map(({ guide, section }, i) => <li key={guide.slug + '/' + (section?.id ?? '')}
        role="option" id={'guide-result-' + i} aria-selected={selected === i}
        onMouseDown={event => event.preventDefault()} onClick={() => choose(i)}>
        <div><small>{guide.label}</small>{section?.title ?? guide.title}</div>
        <ArrowRight aria-hidden="true" />
      </li>)}
    </ul>
  </Modal>
}
