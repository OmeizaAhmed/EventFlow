import { useLayoutEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'

type Props = { locked?: boolean; title: string; children: ReactNode; onClose: () => void }
function Overlay({ title, children, onClose, variant, locked }: Props & { variant: 'modal' | 'drawer' }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useLayoutEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={ref} className={variant} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); if (!locked) onClose() }}
    onClick={event => { if (!locked && event.target === event.currentTarget) onClose() }}>
    <div className="overlay-content">
      <header className="overlay-header"><h2 id={titleId}>{title}</h2>
        {!locked && <button type="button" aria-label={'Close ' + title} className="icon-button" onClick={onClose}><X /></button>}
      </header>
      {children}
    </div>
  </dialog>
}
export function Modal(props: Props) { return <Overlay {...props} variant="modal" /> }
export function Drawer(props: Props) { return <Overlay {...props} variant="drawer" /> }
