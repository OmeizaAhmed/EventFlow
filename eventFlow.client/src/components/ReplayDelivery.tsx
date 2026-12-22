import { useState } from 'react'
import { Link, useFetcher, useLocation } from 'react-router-dom'
import { ArrowUpRight, RotateCcw } from 'lucide-react'
import { deliveryPath } from '../api/overview'
import type { DeliveryDetail } from '../api/overview'
import type { replayAction } from '../overview-loaders'
import { Modal } from './Overlay'
import { Button } from './Controls'

type Props = { projectId: string; detail: DeliveryDetail; reason?: string; busy: boolean }

export function ReplayDelivery({ projectId, detail, reason, busy }: Props) {
  const [open, setOpen] = useState(false)
  const { state } = useLocation()
  const replay = useFetcher<typeof replayAction>()
  const sending = replay.state !== 'idle'
  const created = replay.data?.deliveryId
  const close = () => setOpen(false)

  return <>
    <Button variant="primary" aria-haspopup="dialog" disabled={!!reason || busy || sending}
      aria-describedby={reason ? 'replay-reason' : undefined} onClick={() => {
        replay.reset()
        setOpen(true)
      }}>
      <RotateCcw />Replay delivery
    </Button>
    {reason && <p id="replay-reason" className="muted">{reason}</p>}
    {open && <Modal title="Replay delivery" onClose={close}>
      {created && !sending ? <>
        <p role="status">Replay accepted. The original delivery and its attempts are unchanged.</p>
        <div className="actions">
          <Button onClick={close}>Close</Button>
          <Link className="button primary" state={state} to={deliveryPath(projectId, created)}>
            View new delivery <ArrowUpRight />
          </Link>
        </div>
      </> : <replay.Form method="post" className="form-stack">
        <p>Send <code>{detail.delivery.eventType}</code> again to this endpoint?</p>
        <code>{detail.endpointUrl}</code>
        <p>The receiver may process this event twice. Other endpoints will be unaffected.</p>
        {!sending && replay.data?.error && <p className="error-text" role="alert">{replay.data.error}</p>}
        <div className="actions">
          <Button onClick={close}>{sending ? 'Close' : 'Cancel'}</Button>
          <Button variant="primary" type="submit" disabled={!!reason || busy} busy={sending}>
            {sending ? 'Replaying…' : 'Confirm replay'}
          </Button>
        </div>
      </replay.Form>}
    </Modal>}
    {!open && sending && <p role="status">Submitting replay…</p>}
    {!open && !sending && created && <p role="status">Replay accepted.{' '}
      <Link state={state} to={deliveryPath(projectId, created)}>View new delivery</Link>
    </p>}
    {!open && !sending && replay.data?.error && <p role="alert" className="error-text">{replay.data.error}</p>}
  </>
}
