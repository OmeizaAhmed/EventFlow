import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'

type Action = { label: string; icon: ReactNode; run: () => void; danger?: boolean }

export function RowActions({ name, actions }: { name: string; actions: Action[] }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  function close() {
    trigger.current?.focus()
    setOpen(false)
  }
  return <div ref={root} className="row-actions" onKeyDown={e => {
    if (open && e.key === 'Escape') close()
  }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
    <button ref={trigger} type="button" className="icon-button" aria-expanded={open}
      aria-label={'Actions for ' + name} onClick={() => setOpen(!open)}><Ellipsis /></button>
    {open && <div className="row-menu">
      {actions.map(action => <button key={action.label} type="button"
        className={action.danger ? 'error-text' : undefined} onClick={() => { close(); action.run() }}>
        {action.icon}{action.label}
      </button>)}
    </div>}
  </div>
}
