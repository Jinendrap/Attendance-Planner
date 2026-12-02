import { useEffect, useState } from 'react'
import { supabase } from './supabaseClient.js'
import { DAYS, WEEK_ORDER, hhmm } from './config.js'
import { toMin } from './dateUtils.js'
import { applySlotPlan } from './slotApply.js'
import SlotChangeModal from './SlotChangeModal.jsx'
import { syncHolidays } from './holidays.js'
import { attOf } from './calendarLogic.js'
import { AddSubjectForm, AddClassForm } from './AddForms.jsx'
import HoursPanel from './HoursPanel.jsx'

export default function Home({ semester, userId, onImport }) {
  const [subjects, setSubjects] = useState([])
  const [slots, setSlots] = useState([])
  const [count, setCount] = useState(0)
  const [state, setState] = useState('loading')
  const [note, setNote] = useState('')
  const [reload, setReload] = useState(0)
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(false)
  const [editError, setEditError] = useState('')
  const [adding, setAdding] = useState(null) // 'subject' | 'class' | null
  const [pending, setPending] = useState(null) // a timetable change waiting for the "which classes?" answer

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [s, t, c] = await Promise.all([
        supabase.from('subjects').select('*').eq('semester_id', semester.id).order('name'),
        supabase.from('timetable_slots').select('*, subjects(name, colour)').eq('semester_id', semester.id).order('start_time'),
        supabase.from('sessions').select('id', { count: 'exact', head: true }).eq('semester_id', semester.id),
      ])
      if (cancelled) return
      if (s.error || t.error || c.error) { setState('error'); return }
      setSubjects(s.data); setSlots(t.data); setCount(c.count || 0); setState('ready')
    })()
    return () => { cancelled = true }
  }, [semester.id, reload])

  async function savePct(subject, value) {
    const pct = Number(value)
    if (!(pct >= 1 && pct <= 100) || pct === subject.required_pct) return
    const { error } = await supabase.from('subjects').update({ required_pct: pct }).eq('id', subject.id)
    if (error) { setNote('Could not save the percentage.'); return }
    setSubjects(subjects.map((x) => (x.id === subject.id ? { ...x, required_pct: pct } : x)))
    setNote(`${subject.name}: required attendance set to ${pct}%.`)
  }

  async function saveCredits(subject, value) {
    const credits = Number(value)
    if (!Number.isInteger(credits) || credits < 1 || credits > 10 || credits === (subject.credits || 4)) return
    const { error } = await supabase.from('subjects').update({ credits }).eq('id', subject.id)
    if (error) { setNote('Could not save the credits. Run phase12_credits_experiential.sql in Supabase, then refresh.'); return }
    setSubjects(subjects.map((x) => (x.id === subject.id ? { ...x, credits } : x)))
    setNote(`${subject.name}: ${credits} credits = ${credits * 15} hours.`)
  }

  const done = (message) => { setAdding(null); setNote(message); setReload((r) => r + 1) }

  async function deleteSubject(s) {
    const q = await supabase.from('sessions').select('id, attendance(status)').eq('subject_id', s.id)
    if (q.error) { setNote('Could not check this subject. Try again.'); return }
    const marks = q.data.filter((r) => attOf(r)).length
    const ok = window.confirm(`Delete "${s.name}"?\n\nThis removes its weekly classes, ${q.data.length} scheduled sessions and ${marks} attendance marks. It cannot be undone.`)
    if (!ok) return
    const r = await supabase.from('subjects').delete().eq('id', s.id)
    if (r.error) { setNote('Could not delete the subject. Try again.'); return }
    // Remember it, so re-importing from Google Calendar does not bring it back (optional table).
    await supabase.from('ignored_subjects').upsert(
      { user_id: userId, semester_id: semester.id, name_key: s.name.toLowerCase() },
      { onConflict: 'user_id,semester_id,name_key', ignoreDuplicates: true },
    )
    done(`Deleted "${s.name}".`)
  }

  async function deleteSlot(x) {
    const q = await supabase.from('sessions').select('*, attendance(id, status)').eq('slot_id', x.id)
    if (q.error) { setNote('Could not check this class. Try again.'); return }
    setPending({ kind: 'delete', error: '', items: [{ slot: x, rows: q.data, vals: null }], what: `${DAYS[x.weekday]} ${hhmm(x.start_time)}–${hhmm(x.end_time)}, ${x.subjects?.name}` })
  }

  const startEdit = (x) => {
    setEditError('')
    setEditing({ id: x.id, subjectId: x.subject_id, weekday: x.weekday, start: hhmm(x.start_time), end: hhmm(x.end_time), sessions: x.sessions_per_class, room: x.room, faculty: x.faculty, applyAll: true })
  }

  // Step 1: check the form and load the affected classes, then ask which classes to change.
  async function saveEdit() {
    const f = editing
    const slot = slots.find((x) => x.id === f.id)
    const n = Number(f.sessions)
    const okTime = (t) => /^\d{2}:\d{2}$/.test(t) && toMin(t) < 24 * 60
    if (!okTime(f.start) || !okTime(f.end)) { setEditError('Pick a start and end time.'); return }
    if (toMin(f.end) <= toMin(f.start)) { setEditError('The end time must be after the start time.'); return }
    if (!Number.isInteger(n) || n < 1 || n > 6) { setEditError('Sessions must be a whole number from 1 to 6.'); return }
    setBusy(true); setEditError('')
    try {
      const targets = f.applyAll
        ? slots.filter((x) => x.subject_id === slot.subject_id && hhmm(x.start_time) === hhmm(slot.start_time) && hhmm(x.end_time) === hhmm(slot.end_time))
        : [slot]
      const items = []
      for (const t of targets) {
        const main = t.id === slot.id
        const vals = {
          subjectId: main ? f.subjectId : t.subject_id, weekday: main ? Number(f.weekday) : t.weekday,
          start: f.start, end: f.end, sessions: n,
          room: main ? f.room.trim() : t.room, faculty: main ? f.faculty.trim() : t.faculty,
        }
        const ss = await supabase.from('sessions').select('*, attendance(id, status)').eq('slot_id', t.id)
        if (ss.error) throw ss.error
        items.push({ slot: t, rows: ss.data, vals })
      }
      const subjName = (id) => subjects.find((x) => x.id === id)?.name || 'subject'
      const bits = []
      if (f.subjectId !== slot.subject_id) bits.push(`subject ${subjName(slot.subject_id)} → ${subjName(f.subjectId)}`)
      if (Number(f.weekday) !== slot.weekday) bits.push(`day ${DAYS[slot.weekday]} → ${DAYS[Number(f.weekday)]}`)
      if (f.start !== hhmm(slot.start_time) || f.end !== hhmm(slot.end_time)) bits.push(`time ${hhmm(slot.start_time)}–${hhmm(slot.end_time)} → ${f.start}–${f.end}`)
      if (n !== slot.sessions_per_class) bits.push(`sessions ${slot.sessions_per_class} → ${n}`)
      if (f.room.trim() !== (slot.room || '') || f.faculty.trim() !== (slot.faculty || '')) bits.push('room or faculty')
      setPending({ kind: 'edit', error: '', items, what: `${subjName(slot.subject_id)}, ${DAYS[slot.weekday]}: ${bits.join(', ') || 'no change'}` })
    } catch (e) {
      setEditError(e.message || 'Could not check the classes. Try again.')
    }
    setBusy(false)
  }

  // Step 2: after the answer, change the weekly class and its dated sessions.
  async function confirmChange(plans) {
    const p = pending
    setPending({ ...p, busy: true, error: '' })
    try {
      if (p.kind === 'delete') {
        await applySlotPlan(plans[0])
        const r2 = await supabase.from('timetable_slots').delete().eq('id', p.items[0].slot.id)
        if (r2.error) throw r2.error
        await syncHolidays(semester.id)
        setPending(null)
        done(`Weekly class deleted (${plans[0].summary.removed} sessions removed).`)
        return
      }
      for (const it of p.items) {
        const up = await supabase.from('timetable_slots')
          .update({ subject_id: it.vals.subjectId, weekday: it.vals.weekday, start_time: it.vals.start, end_time: it.vals.end, sessions_per_class: it.vals.sessions, room: it.vals.room, faculty: it.vals.faculty })
          .eq('id', it.slot.id)
        if (up.error) throw new Error(up.error.code === '23505' ? 'This subject already has a class on that day at that start time.' : up.error.message)
      }
      for (const plan of plans) await applySlotPlan(plan)
      await syncHolidays(semester.id)
      const S = plans.reduce((a, x) => ({ c: a.c + x.summary.classes, k: a.k + x.summary.kept }), { c: 0, k: 0 })
      setPending(null); setEditing(null)
      setNote(`Updated ${p.items.length} weekly ${p.items.length === 1 ? 'class' : 'classes'}: ${S.c} class days changed, ${S.k} attendance marks kept.`)
      setReload((r) => r + 1)
    } catch (e) {
      setPending({ ...p, busy: false, error: e.message || 'Could not save the change. Nothing else was changed.' })
    }
  }

  if (state === 'loading') return <section className="panel"><p>Loading…</p></section>
  if (state === 'error') {
    return <section className="panel"><h2>Database not ready</h2><p className="error">The Phase 2 tables were not found. Run the Phase 2 SQL in Supabase, then refresh this page.</p></section>
  }
  if (!subjects.length) {
    return (
      <section className="panel">
        <h2>{semester.name}</h2>
        <p>No timetable yet. Import it from your Google Calendar, or add your subjects by hand.</p>
        <div className="row">
          <button onClick={onImport}>Import from Google Calendar</button>
          <button className="secondary" onClick={() => setAdding(adding === 'subject' ? null : 'subject')}>+ Add subject</button>
        </div>
        {adding === 'subject' && <AddSubjectForm semester={semester} userId={userId} onDone={done} onCancel={() => setAdding(null)} />}
        {note && <p className="muted">{note}</p>}
      </section>
    )
  }
  return (
    <>
      <section className="panel">
        <div className="row spread">
          <div><h2>{semester.name}</h2><p className="muted">{semester.start_date} to {semester.end_date} · {count} sessions scheduled</p></div>
          <button className="secondary" onClick={onImport}>Re-import from Google Calendar</button>
        </div>
        {note && <p className="muted">{note}</p>}
      </section>
      <section className="panel">
        <div className="row spread">
          <h3 style={{ margin: 0 }}>Subjects</h3>
          <button className="secondary small" onClick={() => setAdding(adding === 'subject' ? null : 'subject')}>+ Add subject</button>
        </div>
        {adding === 'subject' && <AddSubjectForm semester={semester} userId={userId} onDone={done} onCancel={() => setAdding(null)} />}
        <div className="grid">
          {subjects.map((s) => (
            <div className="subject" key={s.id} style={{ borderLeftColor: s.colour }}>
              <div className="row spread nomargin"><strong>{s.name}</strong><button className="secondary small danger" onClick={() => deleteSubject(s)}>Delete</button></div>
              <div className="formgrid">
                <label>Required %
                  <input type="number" min="1" max="100" defaultValue={s.required_pct} onBlur={(e) => savePct(s, e.target.value)} />
                </label>
                <label>Credits ({(s.credits || 4) * 15} h)
                  <input type="number" min="1" max="10" defaultValue={s.credits || 4} onBlur={(e) => saveCredits(s, e.target.value)} />
                </label>
              </div>
            </div>
          ))}
        </div>
      </section>
      <HoursPanel semester={semester} subjects={subjects} version={reload + count} onChanged={() => setReload((r) => r + 1)} />
      <section className="panel">
        <div className="row spread">
          <h3 style={{ margin: 0 }}>Weekly timetable</h3>
          <button className="secondary small" onClick={() => setAdding(adding === 'class' ? null : 'class')}>+ Add weekly class</button>
        </div>
        {adding === 'class' && <AddClassForm semester={semester} subjects={subjects} userId={userId} onDone={done} onCancel={() => setAdding(null)} />}
        {WEEK_ORDER.map((d) => {
          const list = slots.filter((x) => x.weekday === d)
          if (!list.length) return null
          return (
            <div key={d} className="day">
              <h4>{DAYS[d]}</h4>
              {list.map((x) => (
                <div key={x.id}>
                  <div className="slot" style={{ borderLeftColor: x.subjects?.colour }}>
                    <span className="time">{hhmm(x.start_time)}–{hhmm(x.end_time)}</span>
                    <span className="grow"><strong>{x.subjects?.name}</strong> · {x.room || 'No room'} · {x.faculty || 'No faculty'} · {x.sessions_per_class} {x.sessions_per_class === 1 ? 'session' : 'sessions'}</span>
                    <button className="secondary small" onClick={() => startEdit(x)}>Edit</button>
                    <button className="secondary small danger" onClick={() => deleteSlot(x)}>Delete</button>
                  </div>
                  {editing?.id === x.id && (
                    <div className="editform">
                      <div className="formgrid">
                        <label>Subject
                          <select value={editing.subjectId} onChange={(e) => setEditing({ ...editing, subjectId: e.target.value })}>
                            {subjects.map((sj) => <option key={sj.id} value={sj.id}>{sj.name}</option>)}
                          </select>
                        </label>
                        <label>Day
                          <select value={editing.weekday} onChange={(e) => setEditing({ ...editing, weekday: Number(e.target.value) })}>
                            {WEEK_ORDER.map((d) => <option key={d} value={d}>{DAYS[d]}</option>)}
                          </select>
                        </label>
                        <label>Start<input type="time" value={editing.start} onChange={(e) => setEditing({ ...editing, start: e.target.value })} /></label>
                        <label>End<input type="time" value={editing.end} onChange={(e) => setEditing({ ...editing, end: e.target.value })} /></label>
                        <label>Sessions<input type="number" min="1" max="6" value={editing.sessions} onChange={(e) => setEditing({ ...editing, sessions: e.target.value })} /></label>
                        <label>Room<input type="text" value={editing.room} onChange={(e) => setEditing({ ...editing, room: e.target.value })} /></label>
                        <label>Faculty<input type="text" value={editing.faculty} onChange={(e) => setEditing({ ...editing, faculty: e.target.value })} /></label>
                      </div>
                      <label className="check">
                        <input type="checkbox" checked={editing.applyAll} onChange={(e) => setEditing({ ...editing, applyAll: e.target.checked })} />
                        Apply time and sessions to every day where this subject has the same time (subject, day, room and faculty change only here)
                      </label>
                      {editError && <p className="error">{editError}</p>}
                      <div className="row">
                        <button onClick={saveEdit} disabled={busy}>{busy ? 'Checking…' : 'Save changes'}</button>
                        <button className="secondary" onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        })}
      </section>
      {pending && <SlotChangeModal items={pending.items} deleting={pending.kind === 'delete'} what={pending.what} busy={pending.busy} error={pending.error} onConfirm={confirmChange} onCancel={() => setPending(null)} />}
    </>
  )
}
