import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CircleCheck, X } from 'lucide-react'
import { ToastContext } from './toast-context'

export function ToastProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<{ id: number; text: string }[]>([])
  const timers = useRef(new Map<number, number>())
  const sequence = useRef(0)
  const dismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    setMessages(current => current.filter(item => item.id !== id))
  }, [])
  useEffect(() => {
    const pending = timers.current
    return () => pending.forEach(timer => clearTimeout(timer))
  }, [])
  const notify = useCallback((text: string) => {
    const id = ++sequence.current
    setMessages(current => [...current, { id, text }])
    timers.current.set(id, window.setTimeout(() => dismiss(id), 6500))
  }, [dismiss])
  return <ToastContext.Provider value={notify}>{children}
    <div className="toasts" aria-live="polite" aria-relevant="additions">{messages.map(({ id, text }) =>
      <div className="toast" key={id}><CircleCheck aria-hidden="true" />{text}
        <button className="icon-button" aria-label="Dismiss notification" onClick={() => dismiss(id)}><X /></button>
      </div>)}</div>
  </ToastContext.Provider>
}
