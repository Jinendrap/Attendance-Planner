import { useEffect, useMemo, useState } from 'react'
import { fmt, toMin } from './dateUtils.js'
import Expand from './Expand.jsx'
import RemarksPanel from './RemarksPanel.jsx'
import { hm } from './units.js'

const REASONS = ['Unwell', 'Travel', 'Family', 'Personal work', 'Overslept', 'Transport issue']
const pct1 = (p) => `${Math.floor(p * 10) / 10}%`
const mins = (p) => toMin(p.end) - toMin(p.start)
const sum = (a) => a.reduce((n, x) => n + x, 0)
const label = (att) => (!att ? 'Not marked' : att.status === 'present' ? 'Present' : `Absent${att.reason ? ` (${att.reason})` : ''}`)

function choice(list) {
  const marked = list.filter((p) => p.att)
  if (!marked.length) return null
  if (marked.length < list.length) return 'partial'
  if (marked.every((p) => p.att.status === 'present')) return 'present'
  if (marked.every((p) => p.att.status === 'absent')) return 'absent'
  return 'partial'
}

function Reason({ onPick, onBack }) {
  const [text, setText] = useState('')
  return (
    <div className="cs-reason">
      <p className="cs-small">Reason for absence (optional)</p>
      <div className="cs-chips">
        {REASONS.map((r) => <button key={r} type="button" className="cs-chip" onClick={() => onPick(r)}>{r}</button>)}
      </div>
      <div className="cs-reasonrow">
        <input type="text" placeholder="Other reason" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="button" className="cs-mini" onClick={() => onPick(text.trim() || null)}>{text.trim() ? 'Save' : 'No reason'}</button>
        <button type="button" className="cs-mini ghost" onClick={onBack}>Back</button>
      </div>
    </div>
  )
}

function Switch({ on, disabled, name, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={name} disabled={disabled} className={`cs-switch${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
      <span />
    </button>
  )
}

const Chevron = ({ open }) => (
  <svg className={`cs-chev${open ? ' open' : ''}`} width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 2l6 6-6 6" /></svg>
)

export default function ClassSheet({ block, semester, onMark, onClose, loadImpact, planCancel, doCancel, onRestore, onDeleteExtra, onSwap }) {
  const scheduled = block.status === 'scheduled'
  const everySession = block.list
  const list = scheduled ? block.active : everySession
  const multi = everySession.length > 1
  const allExp = list.every((p) => p.exp)
  const sel = choice(list)
  const [section, setSection] = useState(null) // 'sessions' | 'remarks' | null: one open at a time
  const [cancelFor, setCancelFor] = useState(null) // 'all', one session id, or null
  const [picking, setPicking] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [base, setBase] = useState(null)
  const [cancel, setCancel] = useState({ loading: false, plan: null, info: null, error: '', busy: false })

  async function run(marks) {
    setBusy(true); setErr('')
    try { await onMark(marks) } catch (e) { setErr(e?.friendly ? e.message : 'Could not save that. Please try again.') } finally { setBusy(false); setPicking(null) }
  }
  const apply = (targets, status, reason) => run(targets.map((p) => ({ sessionId: p.id, status, reason })))
  const setExp = (targets, value) => run(targets.map((p) => ({ sessionId: p.id, experiential: value })))

  const sig = list.map((p) => `${p.id}:${p.att?.status || ''}:${p.exp ? 1 : 0}`).join()
  useEffect(() => {
    if (!scheduled || allExp) return undefined
    let off = false
    loadImpact(block).then((r) => { if (!off) setBase(r) }).catch(() => {})
    return () => { off = true }
  }, [block.key, sig]) // eslint-disable-line react-hooks/exhaustive-deps

  const impact = useMemo(() => {
    if (!base) return null
    const ns = list.filter((p) => !p.exp)
    const total = sum(ns.map(mins))
    const cur = ns.filter((p) => p.att)
    const curMarked = sum(cur.map(mins))
    const curPresent = sum(cur.filter((p) => p.att.status === 'present').map(mins))
    const calc = (A, T) => (T > 0 ? (100 * A) / T : null)
    return {
      now: calc(base.A, base.T), required: base.required,
      present: calc(base.A - curPresent + total, base.T - curMarked + total),
      absent: calc(base.A - curPresent, base.T - curMarked + total),
    }
  }, [base, list])

  const delta = (v) => {
    if (impact.now === null || v === null) return 'first mark'
    const d = Math.round((v - impact.now) * 10) / 10
    return d === 0 ? 'no change' : `${d > 0 ? '+' : '−'}${Math.abs(d)} points`
  }

  const idsFor = (key) => (key === 'all' ? list.map((p) => p.id) : [key])
  async function openCancel(key) {
    if (cancelFor === key) { setCancelFor(null); return }
    setCancelFor(key)
    if (key === 'all') setSection(null)
    setCancel({ loading: true, plan: null, info: null, error: '', busy: false })
    try {
      const r = await planCancel(block, idsFor(key))
      setCancel({ loading: false, plan: r.plan, info: r.info, error: '', busy: false })
    } catch {
      setCancel({ loading: false, plan: null, info: null, error: 'Could not check for a make-up slot. You can still cancel.', busy: false })
    }
  }
  async function confirmCancel(withMakeup) {
    setCancel((c) => ({ ...c, busy: true }))
    await doCancel(block, withMakeup ? cancel.plan : null, idsFor(cancelFor))
    setCancelFor(null)
    setCancel({ loading: false, plan: null, info: null, error: '', busy: false })
  }

  const item = cancel.plan && cancel.plan.items[0]
  const mk = item ? item.rows : []
  const dayText = (d) => fmt(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  let cancelText
  if (cancel.loading) cancelText = 'Checking for free time at the end…'
  else if (cancel.error) cancelText = cancel.error
  else if (mk.length) cancelText = `${hm(item.addMin)} would be added in ${mk.length} ${mk.length === 1 ? 'session' : 'sessions'}: ${dayText(item.first)}${item.last !== item.first ? ` to ${dayText(item.last)}` : ''}, at the same time as this class's weekly slot.${item.beyondEnd ? ` That is after the semester ends on ${dayText(semester.end_date)}.` : ''}`
  else if (item && item.note) cancelText = item.note
  else if (cancel.info) cancelText = `Nothing needs to be added: ${block.subject} has ${hm(cancel.info.scheduledMin)} scheduled against ${hm(cancel.info.allowedMin)} of credit hours, so it stays at or above its credit hours without ${cancelFor === 'all' ? 'this class' : 'this session'}.`
  else cancelText = 'Nothing needs to be added.'

  const cancelPanel = (
    <div className="cs-cancel">
      <strong>Add it again at the end?</strong>
      <p>{cancelText}</p>
      {mk.length > 0 && <p className="cs-small">It is added as an extra class, unmarked. You can delete it in the Calendar.</p>}
      <div className="cs-stack">
        <button type="button" className="cs-primary" disabled={cancel.busy || cancel.loading || !mk.length} onClick={() => confirmCancel(true)}>{cancel.busy ? 'Saving…' : 'Cancel and add make-up'}</button>
        <button type="button" className="cs-secondary" disabled={cancel.busy} onClick={() => confirmCancel(false)}>Just cancel</button>
      </div>
    </div>
  )

  const details = [
    `${block.parts} ${block.parts === 1 ? 'session' : 'sessions'}${list.length < everySession.length ? ` (${everySession.length - list.length} cancelled)` : ''}`,
    block.room ? `Room ${block.room}` : '', block.faculty || '', block.isExtra ? 'Extra class' : '',
  ].filter(Boolean).join(' · ')

  return (
    <div className="modal cs" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={block.subject}>
      <div className="cs-head">
        <span className="cs-bar" style={{ background: block.colour }} />
        <h3>{block.subject}</h3>
        <button type="button" className="cs-close" aria-label="Close" onClick={onClose}>
          <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" /></svg>
        </button>
      </div>
      <p className="cs-when">{fmt(block.date, { weekday: 'short', day: 'numeric', month: 'short' })} · {block.start}–{block.end} · {hm(sum(list.map(mins)))}</p>
      <p className="cs-meta">{details}</p>

      {block.status === 'cancelled' && <p className="cs-note">This class is cancelled.</p>}
      {block.status === 'holiday' && <p className="cs-note">This day is a holiday. Change it under Leave &amp; holidays.</p>}

      {scheduled && !allExp && (
        <div className="cs-impact">
          {impact && (
            <>
              <p className="cs-small">{impact.now === null ? 'Nothing marked yet for this subject' : <>Subject attendance now <strong>{pct1(impact.now)}</strong></>} · required {impact.required}%</p>
              <div className="cs-two">
                <div className="cs-card"><span>IF PRESENT</span><strong className="ok">{impact.present === null ? '—' : pct1(impact.present)}</strong><em className="ok">{delta(impact.present)}</em></div>
                <div className="cs-card"><span>IF ABSENT</span><strong className="bad">{impact.absent === null ? '—' : pct1(impact.absent)}</strong><em className="bad">{delta(impact.absent)}</em></div>
              </div>
            </>
          )}
        </div>
      )}

      {scheduled && (allExp
        ? <p className="cs-note">Experiential: counted as Present automatically.</p>
        : (
          <>
            <div className="cs-two cs-actions">
              <button type="button" className={`cs-act present${sel === 'present' ? ' on' : ''}`} aria-pressed={sel === 'present'} disabled={busy} onClick={() => apply(list, sel === 'present' ? null : 'present')}>{sel === 'present' ? '✓ ' : ''}Present</button>
              <button type="button" className={`cs-act absent${sel === 'absent' ? ' on' : ''}`} aria-pressed={sel === 'absent'} disabled={busy} onClick={() => (sel === 'absent' ? apply(list, null) : setPicking(picking === 'all' ? null : 'all'))}>{sel === 'absent' ? '✓ ' : ''}Absent</button>
            </div>
            <Expand open={picking === 'all'}><Reason onPick={(r) => apply(list, 'absent', r)} onBack={() => setPicking(null)} /></Expand>
            {sel === 'partial' && <p className="cs-small">Some sessions are marked separately.</p>}
            {sel === 'absent' && list.find((p) => p.att?.reason) && <p className="cs-small">Reason: {list.find((p) => p.att?.reason).att.reason}</p>}
            {list.some((p) => p.att) && <button type="button" className="cs-link" disabled={busy} onClick={() => apply(list.filter((p) => p.att), null)}>Clear mark</button>}
          </>
        ))}
      {err && <p className="error">{err}</p>}

      <div className="cs-list">
        {scheduled && multi && (
          <div className="cs-item">
            <button type="button" className="cs-row" aria-expanded={section === 'sessions'} onClick={() => setSection(section === 'sessions' ? null : 'sessions')}>
              <span className="cs-grow"><span className="cs-rowtitle">Sessions</span><span className="cs-rowsub">Mark or cancel each one</span></span><Chevron open={section === 'sessions'} />
            </button>
            <Expand open={section === 'sessions'}>
              <div className="cs-inner">
                {everySession.map((p, i) => (p.status !== 'scheduled' ? (
                  <div key={p.id} className="cs-sess">
                    <div className="cs-sesshead"><strong>{p.start}–{p.end}</strong><span>{p.status === 'cancelled' ? 'Cancelled' : 'Holiday'}</span></div>
                    {p.status === 'cancelled' && <div className="cs-tools"><button type="button" className="cs-tool" disabled={busy} onClick={() => onRestore([p.id])}>Restore session</button></div>}
                  </div>
                ) : (
                  <div key={p.id} className="cs-sess">
                    <div className="cs-sesshead"><strong>{p.start}–{p.end}</strong><span>{p.exp ? 'Experiential' : label(p.att)}</span></div>
                    {!p.exp && (
                      <div className="cs-two">
                        <button type="button" className={`cs-act present sm${p.att?.status === 'present' ? ' on' : ''}`} disabled={busy} onClick={() => apply([p], p.att?.status === 'present' ? null : 'present')}>{p.att?.status === 'present' ? '✓ ' : ''}Present</button>
                        <button type="button" className={`cs-act absent sm${p.att?.status === 'absent' ? ' on' : ''}`} disabled={busy} onClick={() => (p.att?.status === 'absent' ? apply([p], null) : setPicking(picking === p.id ? null : p.id))}>{p.att?.status === 'absent' ? '✓ ' : ''}Absent</button>
                      </div>
                    )}
                    {!p.exp && <Expand open={picking === p.id}><Reason onPick={(r) => apply([p], 'absent', r)} onBack={() => setPicking(null)} /></Expand>}
                    <div className="cs-tools">
                      <button type="button" className={`cs-tool${p.exp ? ' on' : ''}`} aria-pressed={p.exp} disabled={busy} onClick={() => setExp([p], !p.exp)}>{p.exp ? '★ Experiential' : 'Experiential'}</button>
                      {p.att && !p.exp && <button type="button" className="cs-tool" disabled={busy} aria-label="Clear mark" onClick={() => apply([p], null)}>Clear</button>}
                      {list.length > 1 && <button type="button" className="cs-tool danger" aria-label="Cancel this session" aria-expanded={cancelFor === p.id} disabled={busy} onClick={() => openCancel(p.id)}>{cancelFor === p.id ? 'Keep' : 'Cancel'}</button>}
                    </div>
                    <Expand open={cancelFor === p.id}>{cancelPanel}</Expand>
                  </div>
                )))}
              </div>
            </Expand>
          </div>
        )}
        {scheduled && (
          <div className="cs-item">
            <div className="cs-row static">
              <span className="cs-grow"><span className="cs-rowtitle">Experiential class{multi ? ' (all sessions)' : ''}</span><span className="cs-rowsub">Counts as present</span></span>
              <Switch on={allExp} disabled={busy} name="Experiential class" onChange={(v) => setExp(list, v)} />
            </div>
          </div>
        )}
        <div className="cs-item">
          <button type="button" className="cs-row" aria-expanded={section === 'remarks'} onClick={() => setSection(section === 'remarks' ? null : 'remarks')}>
            <span className="cs-grow"><span className="cs-rowtitle">Remarks</span><span className="cs-rowsub">Notes and deadlines for this class</span></span><Chevron open={section === 'remarks'} />
          </button>
          <Expand open={section === 'remarks'}>
            <div className="cs-inner"><RemarksPanel semesterId={semester.id} subjectId={block.subjectId} date={block.date} start={block.start} /></div>
          </Expand>
        </div>
      </div>

      {scheduled && (
        <>
          <button type="button" className="cs-cancelbtn" aria-expanded={cancelFor === 'all'} onClick={() => openCancel('all')}>{cancelFor === 'all' ? 'Keep this class' : 'Cancel this class'}</button>
          <Expand open={cancelFor === 'all'}>{cancelPanel}</Expand>
        </>
      )}
      {scheduled && onSwap && <button type="button" className="cs-secondary full" onClick={onSwap}>Swap with another class</button>}
      {block.status === 'cancelled' && <button type="button" className="cs-secondary full" onClick={() => onRestore()}>Restore class</button>}
      {block.isExtra && <button type="button" className="cs-cancelbtn" onClick={onDeleteExtra}>Delete extra class</button>}
    </div>
  )
}
