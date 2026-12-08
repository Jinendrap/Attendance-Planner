import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { fmt } from './dateUtils.js'
import { hm } from './units.js'
import useBackClose from './useBack.js'

// Shows the make-up classes planned after a holiday and asks before adding them.
export default function MakeupModal({ plan, semesterEnd, busy, error, onConfirm, onCancel }) {
  useBackClose(true, onCancel)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel, busy])
  const day = (d) => fmt(d, { day: 'numeric', month: 'short', year: 'numeric' })
  const total = plan.items.reduce((n, i) => n + i.addMin, 0)
  const late = plan.items.some((i) => i.beyondEnd)

  return createPortal(
    <div className="backdrop" onClick={() => !busy && onCancel()}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h3 style={{ marginTop: 0 }}>Add make-up classes?</h3>
        <p className="muted small-text">Holidays cancelled classes, so these subjects are short of their credit hours. The lost time can be added at the end, on the same weekdays and times as the weekly class.</p>
        <div className="previewbox">
          {plan.items.map((i) => (
            <p key={i.subject.id}>
              <strong>{i.subject.name}</strong><br />
              {i.rows.length
                ? <>{hm(i.addMin)} in {i.rows.length} {i.rows.length === 1 ? 'session' : 'sessions'}, {day(i.first)}{i.last !== i.first ? ` to ${day(i.last)}` : ''}. Lost to holidays: {hm(i.lostMin)}.</>
                : <span className="muted">{i.note}</span>}
            </p>
          ))}
        </div>
        {late && <p className="notice">Some of these fall after the semester ends on {day(semesterEnd)}.</p>}
        <p className="muted small-text">They are added as extra classes, unmarked. You can delete any of them in the Calendar.</p>
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button disabled={busy || !total} onClick={onConfirm}>{busy ? 'Adding…' : 'Add them'}</button>
          <button className="secondary" onClick={onCancel} disabled={busy}>Not now</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
