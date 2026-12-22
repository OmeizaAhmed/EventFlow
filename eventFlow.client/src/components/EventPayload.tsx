import { useId, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Copy } from 'lucide-react'
import { useToast } from './toast-context'
import { preparePayload } from '../event-payload'
import type { PayloadLine } from '../event-payload'

function FormattedPayload({ lines }: { lines: PayloadLine[] }) {
  const [folded, setFolded] = useState(new Set<number>())
  function toggle(index: number) {
    const next = new Set(folded)
    if (next.has(index)) next.delete(index)
    else next.add(index)
    setFolded(next)
  }

  const rows = []
  for (let i = 0; i < lines.length; i++) {
    const index = i
    const line = lines[index]
    const hidden = line.end !== undefined && folded.has(index)
    const last = hidden ? lines[line.end!] : line
    rows.push(
      <div className="payload-line" key={index}>
        <span className="line-number" aria-hidden="true">{index + 1}</span>
        <span className="fold-control">
          {line.end !== undefined && <button type="button" aria-expanded={!hidden}
            aria-label={'JSON block on line ' + (index + 1)} onClick={() => toggle(index)}>
            {hidden ? <ChevronRight /> : <ChevronDown />}
          </button>}
        </span>
        <code>
          {'  '.repeat(line.depth)}
          {line.key && <><span className="json-key">{line.key}</span>{': '}</>}
          <span className={'json-' + line.kind}>{line.value}</span>
          {hidden && ' … ' + last.value}
          {last.comma && ','}
        </code>
      </div>,
    )
    if (hidden) i = line.end!
  }
  return rows
}

export function EventPayload({ value, defaultOpen = true }: { value: string; defaultOpen?: boolean }) {
  const notify = useToast()
  const id = useId()
  const [expanded, setExpanded] = useState<boolean | null>(defaultOpen ? true : null)
  const open = expanded === true
  const mounted = expanded !== null
  const [raw, setRaw] = useState(false)
  const payload = useMemo(() => mounted ? preparePayload(value) : null, [mounted, value])
  const canFormat = payload !== null && 'lines' in payload
  const showRaw = raw || !canFormat

  async function copy() {
    try {
      await navigator.clipboard.writeText(showRaw ? value : payload.formatted)
      notify('Payload copied')
    } catch {
      notify('Copy unavailable. Select and copy the payload.')
    }
  }
  return <section className="activity-panel event-payload">
    <header>
      <h2>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setExpanded(!open)}>
          {open ? <ChevronDown /> : <ChevronRight />}Event payload
        </button>
      </h2>
      {open && <div className="payload-modes" role="group" aria-label="Payload format">
        <button type="button" aria-pressed={!showRaw} disabled={!canFormat} onClick={() => setRaw(false)}>Formatted</button>
        <button type="button" aria-pressed={showRaw} onClick={() => setRaw(true)}>Raw</button>
      </div>}
      {(open || defaultOpen) && <button type="button" className="payload-copy" onClick={copy}><Copy />Copy</button>}
    </header>
    <div id={id} hidden={!open}>
      {payload && !canFormat && <p role="status">{payload.reason}</p>}
      {mounted && <div className="payload-code" tabIndex={0} role="region" aria-label="Event payload content">
        {showRaw ? <pre>{value}</pre> : <FormattedPayload lines={payload.lines} />}
      </div>}
    </div>
  </section>
}
