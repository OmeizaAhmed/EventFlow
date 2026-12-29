import { useContext, useEffect, useRef, useState } from 'react'
import { CheckCheck } from 'lucide-react'
import type { Project } from '../api/client'
import { markAllDeadLettersRead } from '../api/overview'
import { Button } from './Controls'
import { Modal } from './Overlay'
import { useToast } from './toast-context'
import { useApiError } from './useApiError'
import { DeadLetterContext } from './useDeadLetters'

type Props = { project: Project; busy: boolean; reload: () => void }

export function MarkAllDeadLettersRead({ project, busy, reload }: Props) {
  const unread = useContext(DeadLetterContext)
  const notify = useToast()
  const describeError = useApiError()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const disabled = busy || saving || !unread?.count
  const close = () => setOpen(false)

  async function confirm() {
    if (disabled || !unread || request.current) return
    const controller = new AbortController()
    request.current = controller
    setSaving(true)
    setError('')
    try {
      const { unreadCount } = await markAllDeadLettersRead(project.projectId, controller.signal)
      if (controller.signal.aborted) return
      unread.updateCount(unreadCount)
      close()
      notify('Dead letters marked as read')
      reload()
    } catch (problem) {
      if (!controller.signal.aborted) setError(describeError(problem))
    } finally {
      request.current = null
      if (!controller.signal.aborted) setSaving(false)
    }
  }

  return <>
    <Button aria-haspopup="dialog" aria-disabled={disabled} onClick={disabled ? undefined : () => {
      setError('')
      setOpen(true)
    }}>
      <CheckCheck aria-hidden="true" />Mark all as read
    </Button>
    {open && <Modal title="Mark all dead letters as read?" onClose={close} locked={saving}>
      <p>This marks all unread dead letters in <strong>{project.name}</strong> as read for everyone,
        including those outside your current filters. No deliveries will be replayed or deleted.</p>
      {error && <p role="alert" className="error-text">{error}</p>}
      {!saving && unread?.count === 0 && <p role="status">All dead letters have already been read.</p>}
      <div className="actions">
        <Button onClick={close} disabled={saving}>Cancel</Button>
        <Button variant="primary" onClick={confirm} busy={saving} disabled={disabled}>
          {saving ? 'Marking…' : 'Mark all as read'}
        </Button>
      </div>
    </Modal>}
  </>
}
