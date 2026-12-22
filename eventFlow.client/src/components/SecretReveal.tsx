import { useEffect, useRef, useState } from 'react'
import { useBlocker } from 'react-router-dom'
import { Button } from './Controls'

export function SecretReveal({ secret, acknowledge }: { secret: string; acknowledge: () => void }) {
  const [feedback, setFeedback] = useState('')
  const copy = useRef<HTMLButtonElement>(null)
  const blocker = useBlocker(true)
  useEffect(() => {
    copy.current?.focus()
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  return <>
    <p>Save this credential now. You can only view it once.</p>
    <code className="secret" tabIndex={0}>{secret}</code>
    <button className="button secondary" type="button" ref={copy} onClick={async () => {
      try {
        await navigator.clipboard.writeText(secret)
        setFeedback('Copied')
      } catch {
        setFeedback('Copy unavailable. Select and copy the credential.')
      }
    }}>Copy</button>
    {feedback && <p role="status">{feedback}</p>}
    {blocker.state === 'blocked' && <p role="alert">Save this credential before leaving.</p>}
    <Button variant="primary" onClick={() => {
      if (blocker.state === 'blocked') blocker.reset()
      acknowledge()
    }}>I have saved it</Button>
  </>
}
