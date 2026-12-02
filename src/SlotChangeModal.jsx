import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { nowIST } from './dateUtils.js'
import { planSlotChange, planSlotDelete, combine, describe } from './slotChange.js'
import useBackClose from './useBack.js'

// Asks whether a timetable change (or delete) should also reach past classes, and shows what it would do first.
// items: [{ slot, rows, vals }] (vals is null when deleting).
export default function SlotChangeModal({ items, deleting, what, busy, error, onConfirm, onCancel }) {
  const [mode, setMode] = useState('future')
  const [from, setFrom] = useState(nowIST().date)
  useBackClose(true, onCancel)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel, busy])

  const scope = mode === 'all' ? null : { from: from || nowIST().date }
  const plans = useMemo(
    () => items.map((it) => (deleting ? planSlotDelete(it.rows, scope) : planSlotChange(it.rows, it.slot, it.vals, scope))),
    [items, deleting, mode, from], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const S = combine(plans)
  const lines = describe(S, deleting)
  const imported = items.some((it) => it.rows.some((r) => r.google_event_id))
  const nothing = deleting ? false : S.classes === 0

  return createPortal(
    <div className="backdrop" onClick={() => !busy && onCancel()}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h3 style={{ marginTop: 0 }}>{deleting ? 'Delete this weekly class?' : 'Change which classes?'}</h3>
        <p className="muted small-text">{what}</p>
        <div className="scopebox">
          <label className="check">
            <input type="radio" name="scope" checked={mode === 'future'} onChange={() => setMode('future')} />
            Future classes only
          </label>
          {mode === 'future' && (
            <label className="scopedate">From this date on
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
          )}
          <label className="check">
            <input type="radio" name="scope" checked={mode === 'all'} onChange={() => setMode('all')} />
            Past classes too (the whole semester)
          </label>
        </div>
        <div className="previewbox">
          <strong>What will happen</strong>
          {lines.map((l) => <p key={l}>{l}</p>)}
          {!deleting && mode === 'all' && <p className="muted small-text">Anything that cannot be worked out is left blank, never guessed.</p>}
        </div>
        {imported && <p className="notice">Some of these classes came from Google Calendar. If you re-import, the old timing can come back.</p>}
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button className={deleting ? 'danger' : ''} disabled={busy || nothing} onClick={() => onConfirm(plans)}>{busy ? 'Working…' : deleting ? 'Delete' : 'Confirm'}</button>
          <button className="secondary" onClick={onCancel} disabled={busy}>Cancel</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
