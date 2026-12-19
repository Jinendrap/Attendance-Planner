import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from './supabaseClient.js'
import { addDays, addMonths, mondayOf, monthGrid, fmt, toMin, nowIST } from './dateUtils.js'
import { toBlocks, blockState, layout, STATE_BADGE } from './calendarLogic.js'
import { withQueue, fetchAllSessions } from './attendance.js'
import { planMakeups } from './makeup.js'
import { minutesOf } from './units.js'
import { hoursFor } from './hoursLogic.js'
import ClassSheet from './ClassSheet.jsx'
import { buildDashboard } from './engine.js'
import ExtraClassForm from './ExtraClassForm.jsx'
import useSwipe from './useSwipe.js'
import useBackClose from './useBack.js'
import Pencil from './Pencil.jsx'
import TaskModal from './TaskModal.jsx'
import { timeOf, KIND_LABEL } from './taskLogic.js'

const PX = 52 // pixels per hour
const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// One class box. It only shows lines that fit completely: any line that is too wide or does not fit in the height is hidden, never cut.
function Blk({ b, st, top, h, onOpen }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const fit = () => {
      const parts = ['.badge', '.rf', '.tm'].map((s) => el.querySelector(s)).filter(Boolean)
      const over = () => el.scrollHeight > el.clientHeight + 1
      el.classList.remove('one')
      parts.forEach((p) => { p.style.display = '' })
      parts.forEach((p) => { if (p.scrollWidth > p.clientWidth + 1) p.style.display = 'none' })
      // Too tall: drop the status and room lines first, then shorten the name to one line, and the time last.
      for (const p of parts.filter((x) => x.classList.contains('badge') || x.classList.contains('rf'))) { if (over() && p.style.display !== 'none') p.style.display = 'none' }
      if (over()) el.classList.add('one')
      const tm = parts.find((x) => x.classList.contains('tm'))
      if (over() && tm) tm.style.display = 'none'
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  })
  return (
    <div className="blkw hp" style={{ top, height: h, left: `${(b.lane * 100) / b.lanes}%`, width: `${100 / b.lanes}%` }}>
      <button
        ref={ref}
        className={`blk ${h < 36 ? 'tiny' : ''} ${st}`}
        title={`${b.subject} ${b.start}–${b.end}${b.faculty ? ` · ${b.faculty}` : ''}`}
        style={{ borderLeftColor: b.colour, background: `${b.colour}22` }}
        onClick={() => onOpen(b)}
      >
        <strong>{b.exp ? '★ ' : ''}{b.subject}</strong>
        <span className="tm">{b.start}–{b.end}</span>
        {(b.room || b.faculty) && <span className="rf">{[b.room, b.faculty].filter(Boolean).join(' · ')}</span>}
        {STATE_BADGE[st] && <span className={`badge ${st}`}>{STATE_BADGE[st]}</span>}
      </button>
      <Pencil seed={Math.round(top / 7) + b.lane} sw={2.6} fx={0.08} fy={0.26} maxX={24} maxY={15} maxW={320} />
    </div>
  )
}

// Swapping a class with another subject's class is switched off for now. Set this to true to bring the button back.
const SHOW_SWAP = false

const taskTip = (t) => `${KIND_LABEL[t.kind] || 'Task'}: ${t.title}${timeOf(t) ? ` · ${timeOf(t)}` : ''}${t.done ? ' (done)' : ''}`

function TaskChip({ t, onTask, pin, style }) {
  return (
    <button
      className={`tchip${pin ? ' pin' : ''}${t.done ? ' done' : ''}`}
      style={{ borderLeftColor: t.subjects?.colour || 'var(--accent)', ...style }}
      title={taskTip(t)}
      onClick={(e) => { e.stopPropagation(); onTask(t) }}
    >
      <span className="flag" aria-hidden="true">⚑</span>
      {timeOf(t) && <b>{timeOf(t)}</b>}
      <span className="tt">{t.title}</span>
    </button>
  )
}

function TimeGrid({ days, byDay, tasksByDay = {}, now, onOpen, onDay, onTask }) {
  const all = days.flatMap((d) => byDay[d] || [])
  const timed = days.flatMap((d) => (tasksByDay[d] || []).filter((t) => timeOf(t)))
  const allDay = days.some((d) => (tasksByDay[d] || []).some((t) => !timeOf(t)))
  const startH = Math.min(8, ...all.map((b) => Math.floor(toMin(b.start) / 60)), ...timed.map((t) => Math.floor(toMin(timeOf(t)) / 60)))
  const endH = Math.max(17, ...all.map((b) => Math.ceil(toMin(b.end) / 60)), ...timed.map((t) => Math.floor(toMin(timeOf(t)) / 60) + 1))
  const hours = Array.from({ length: endH - startH }, (_, i) => startH + i)
  const height = (endH - startH) * PX
  const cols = `44px repeat(${days.length}, minmax(0, 1fr))`
  const lines = {
    height,
    backgroundImage: `repeating-linear-gradient(to bottom, var(--line) 0, var(--line) 1px, transparent 1px, transparent ${PX}px)`,
  }
  return (
    <div className={`${days.length > 1 ? 'scroll ' : ''}tgwrap`}>
      <div className="tg" style={{ gridTemplateColumns: cols, minWidth: days.length > 1 ? 560 : 0 }}>
        <div />
        {days.map((d, i) => (
          <button key={d} className={`tghead hp ${d === now.date ? 'today' : ''}`} onClick={() => onDay(d)}>
            {fmt(d, { weekday: 'short' })} {fmt(d, { day: 'numeric' })}
            <Pencil seed={i} sw={2.4} fx={0.16} fy={0.3} maxX={18} maxY={9} maxW={92} center />
          </button>
        ))}
        {allDay && <div className="adlabel">All day</div>}
        {allDay && days.map((d) => (
          <div key={`ad${d}`} className="adcell">
            {(tasksByDay[d] || []).filter((t) => !timeOf(t)).map((t) => <TaskChip key={t.id} t={t} onTask={onTask} />)}
          </div>
        ))}
        <div className="hours" style={{ height }}>
          {hours.map((h) => <span key={h} style={{ top: (h - startH) * PX }}>{String(h).padStart(2, '0')}:00</span>)}
        </div>
        {days.map((d) => (
          <div key={d} className={`tgcol ${d === now.date ? 'today' : ''}`} style={lines}>
            {layout(byDay[d] || []).map((b) => {
              const st = blockState(b, now)
              const top = ((toMin(b.start) - startH * 60) * PX) / 60
              const h = Math.max(24, ((toMin(b.end) - toMin(b.start)) * PX) / 60 - 2)
              return <Blk key={b.key} b={b} st={st} top={top} h={h} onOpen={onOpen} />
            })}
            {(() => {
              let floor = -1
              return (tasksByDay[d] || []).filter((t) => timeOf(t)).sort((a, b) => timeOf(a).localeCompare(timeOf(b))).map((t) => {
                const base = ((toMin(timeOf(t)) - startH * 60) * PX) / 60
                const top = Math.max(base, floor)
                floor = top + 22
                return (
                  <div key={t.id}>
                    <div className="dline" style={{ top: base }} />
                    <TaskChip t={t} pin onTask={onTask} style={{ top }} />
                  </div>
                )
              })
            })()}
            {d === now.date && now.minutes >= startH * 60 && now.minutes <= endH * 60 && (
              <div className="nowline" style={{ top: ((now.minutes - startH * 60) * PX) / 60 }} />
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function MonthGrid({ date, byDay, tasksByDay = {}, now, onDay }) {
  return (
    <div className="month">
      {WEEKDAY_SHORT.map((w) => <div key={w} className="mhead">{w}</div>)}
      {monthGrid(date).map((d, i) => {
        const list = byDay[d] || []
        const ts = tasksByDay[d] || []
        const more = Math.max(0, list.length - 3) + Math.max(0, ts.length - 2)
        return (
          <button key={d} className={`mcell hp ${d.slice(0, 7) !== date.slice(0, 7) ? 'other' : ''} ${d === now.date ? 'today' : ''}`} onClick={() => onDay(d)}>
            <span className="mnum">{Number(d.slice(8))}</span>
            {ts.slice(0, 2).map((t) => (
              <span key={t.id} className={`chip mtask${t.done ? ' done' : ''}`} title={taskTip(t)} style={{ borderLeftColor: t.subjects?.colour || 'var(--accent)' }}>⚑ {timeOf(t) ? `${timeOf(t)} ` : ''}{t.title}</span>
            ))}
            {list.slice(0, 3).map((b) => (
              <span key={b.key} className={`chip ${blockState(b, now)}`} style={{ background: `${b.colour}30`, borderLeftColor: b.colour }}>{b.subject}</span>
            ))}
            {more > 0 && <span className="more">+{more}</span>}
            <Pencil seed={i} sw={3} fx={0.07} fy={0.1} maxX={14} maxY={10} />
          </button>
        )
      })}
    </div>
  )
}

export default function CalendarView({ semester, onMark, refresh }) {
  const [view, setView] = useState(() => (window.innerWidth < 700 ? 'day' : 'week'))
  const [now, setNow] = useState(nowIST())
  const [date, setDate] = useState(() => {
    const t = nowIST().date
    return t < semester.start_date ? semester.start_date : t > semester.end_date ? semester.end_date : t
  })
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openKey, setOpenKey] = useState(null)
  const [reload, setReload] = useState(0)
  const [tick, setTick] = useState(0)
  const [subjects, setSubjects] = useState([])
  const [extra, setExtra] = useState(null) // { swapOf: block | null }
  const [note, setNote] = useState('')
  const [tasks, setTasks] = useState([])
  const [taskOpen, setTaskOpen] = useState(null)
  const [slide, setSlide] = useState('')

  useEffect(() => {
    supabase.from('subjects').select('*').eq('semester_id', semester.id).order('name')
      .then(({ data }) => { if (data) setSubjects(data) })
  }, [semester.id])

  useBackClose(Boolean(openKey), () => setOpenKey(null))
  useBackClose(Boolean(extra), () => setExtra(null))

  useEffect(() => {
    if (!openKey && !extra) return
    const onKey = (e) => { if (e.key === 'Escape') { if (extra) setExtra(null); else setOpenKey(null) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openKey, extra])

  useEffect(() => { const t = setInterval(() => setNow(nowIST()), 60000); return () => clearInterval(t) }, [])

  const range = useMemo(() => {
    if (view === 'day') return [date, date]
    if (view === 'week') { const m = mondayOf(date); return [m, addDays(m, 6)] }
    const g = monthGrid(date)
    return [g[0], g[41]]
  }, [view, date])

  useEffect(() => {
    let off = false
    setLoading(true)
    supabase.from('sessions').select('*, subjects(name, colour), attendance(status, reason)')
      .eq('semester_id', semester.id).gte('session_date', range[0]).lte('session_date', range[1])
      .order('start_time')
      .then(({ data, error: err }) => {
        if (off) return
        if (err) setError('Could not load classes. Check your internet connection.')
        else { setError(''); setRows(data) }
        setLoading(false)
      })
    return () => { off = true }
  }, [semester.id, range, reload, refresh])

  useEffect(() => {
    let off = false
    supabase.from('tasks').select('*, subjects(name, colour)')
      .eq('semester_id', semester.id).gte('due_date', range[0]).lte('due_date', range[1])
      .then(({ data, error: err }) => { if (!off) setTasks(err ? [] : data) })
    return () => { off = true }
  }, [semester.id, range, reload])

  const tasksByDay = useMemo(() => {
    const out = {}
    for (const t of tasks) (out[t.due_date] ||= []).push(t)
    return out
  }, [tasks])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const blocks = useMemo(() => toBlocks(withQueue(rows)), [rows, tick])
  const byDay = useMemo(() => {
    const out = {}
    for (const b of blocks) (out[b.date] ||= []).push(b)
    return out
  }, [blocks])
  const open = openKey ? blocks.find((b) => b.key === openKey) : null

  const move = (dir) => {
    setSlide(view === 'day' ? (dir > 0 ? 'next' : 'prev') : '')
    setDate(view === 'month' ? addMonths(date, dir) : addDays(date, dir * (view === 'day' ? 1 : 7)))
  }
  const swipeOpts = { onLeft: () => move(1), onRight: () => move(-1), stop: true, sideways: false }
  const swipe = useSwipe(swipeOpts)
  const daySwipe = useSwipe({ ...swipeOpts, drag: true })

  useEffect(() => {
    if (view !== 'day' || openKey || extra) return
    const onKey = (e) => {
      const tag = (e.target && e.target.tagName) || ''
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key === 'ArrowLeft') move(-1)
      else if (e.key === 'ArrowRight') move(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const weekDays = () => {
    const m = mondayOf(date)
    const n = [5, 6].some((i) => (byDay[addDays(m, i)] || []).length) ? (byDay[addDays(m, 6)]?.length ? 7 : 6) : 5
    return Array.from({ length: n }, (_, i) => addDays(m, i))
  }

  const title = view === 'day' ? fmt(date, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
    : view === 'week' ? `${fmt(mondayOf(date), { day: 'numeric', month: 'short' })} – ${fmt(addDays(mondayOf(date), 6), { day: 'numeric', month: 'short', year: 'numeric' })}`
    : fmt(date, { month: 'long', year: 'numeric' })

  async function setStatus(block, status, ids = block.ids) {
    const { error: err } = await supabase.from('sessions').update({ status }).in('id', ids)
    if (err) { setError('Could not update the class. Try again.'); return }
    if (ids.length === block.ids.length) setOpenKey(null)
    setReload(reload + 1)
  }

  async function loadImpact(block) {
    const all = await fetchAllSessions(semester.id)
    const dash = buildDashboard(subjects, all, semester.overall_required_pct, now)
    const row = dash.rows.find((r) => r.subject.id === block.subjectId)
    return { A: row ? row.A : 0, T: row ? row.T : 0, required: row ? row.required : 75 }
  }

  async function planCancel(block, ids = block.ids) {
    const [all, sl, hol] = await Promise.all([
      fetchAllSessions(semester.id),
      supabase.from('timetable_slots').select('*').eq('semester_id', semester.id),
      supabase.from('holidays').select('start_date, end_date').eq('semester_id', semester.id),
    ])
    if (sl.error) throw sl.error
    const gone = new Set(ids)
    const lostMin = all.filter((s) => gone.has(s.id)).reduce((n, s) => n + minutesOf(s), 0)
    const after = all.map((s) => (gone.has(s.id) ? { ...s, status: 'cancelled' } : s))
    const subject = subjects.find((s) => s.id === block.subjectId)
    const plan = planMakeups({
      subjects: [subject], slots: sl.data, sessions: after, holidays: hol.error ? [] : hol.data,
      today: nowIST().date, semesterEnd: semester.end_date, lostOverride: { [subject.id]: lostMin }, useCovered: false,
    })
    const scheduledMin = after.filter((s) => s.subject_id === subject.id && s.status === 'scheduled').reduce((n, s) => n + minutesOf(s), 0)
    return { plan, info: { scheduledMin, allowedMin: hoursFor(subject.credits) * 60 } }
  }
  async function doCancel(block, plan, ids = block.ids) {
    const c = await supabase.from('sessions').update({ status: 'cancelled' }).in('id', ids)
    if (c.error) { setError('Could not update the class. Try again.'); return }
    const what = ids.length === block.ids.length ? 'Class' : 'Session'
    let msg = `${what} cancelled.`
    if (plan) {
      const r = await supabase.from('sessions').insert(plan.inserts)
      msg = r.error ? `${what} cancelled, but the make-up could not be added. Try again from Leave & holidays.` : `${what} cancelled. Added ${plan.inserts.length} make-up ${plan.inserts.length === 1 ? 'session' : 'sessions'} at the end.`
    }
    setNote(msg); setReload((n) => n + 1)
    if (ids.length === block.ids.length) setOpenKey(null)
  }

  async function mark(marks) {
    try {
      const r = await onMark(marks)
      if (r.queued) setTick(tick + 1)
      else setReload(reload + 1)
    } catch (e) {
      setError(e?.friendly ? e.message : 'Could not save attendance. Please try again.')
    }
  }

  async function deleteExtra(block) {
    if (!window.confirm(`Delete this extra class (${block.subject}, ${block.start}–${block.end})?\n\nIts attendance marks are removed too.`)) return
    const { error: err } = await supabase.from('sessions').delete().in('id', block.ids)
    if (err) { setError('Could not delete the class. Try again.'); return }
    setOpenKey(null)
    setNote('Extra class deleted. If it replaced another class, restore that class from the Calendar.')
    setReload(reload + 1)
  }

  const goDay = (d) => { setSlide(''); setDate(d); setView('day') }

  return (
    <section className="panel calpanel">
      <header className="calhead">
        <h2 className="caltitle">{title}</h2>
      </header>
      <div className="calctl">
        <div className="calnav">
          <button className="iconbtn ghost" onClick={() => move(-1)} aria-label="Previous">‹</button>
          <button className="iconbtn ghost" onClick={() => move(1)} aria-label="Next">›</button>
          <button className="secondary small" onClick={() => { setSlide(''); setDate(now.date) }}>Today</button>
          <button className="secondary small extra" disabled={!subjects.length} onClick={() => { setNote(''); setExtra({ swapOf: null }) }}><span className="plus">+</span>Extra class</button>
        </div>
        <div className="seg">
          {['day', 'week', 'month'].map((v) => (
            <button key={v} className={view === v ? 'on' : ''} onClick={() => { setSlide(''); setView(v) }}>{v[0].toUpperCase() + v.slice(1)}</button>
          ))}
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {note && <p className="notice">{note}</p>}
      {view === 'day' && (
        <div className="daystrip" role="group" aria-label="Days of this week">
          {Array.from({ length: 7 }, (_, i) => addDays(mondayOf(date), i)).map((d, i) => (
            <button
              key={d}
              className={`dchip hp ${d === date ? 'on' : ''} ${d === now.date ? 'today' : ''}`}
              aria-pressed={d === date}
              onClick={() => { setSlide(d > date ? 'next' : d < date ? 'prev' : ''); setDate(d) }}
            >
              {fmt(d, { weekday: 'short' })}<b>{Number(d.slice(8))}</b>
              <Pencil seed={i} sw={2.6} fx={0.12} fy={0.14} maxX={12} maxY={9} />
            </button>
          ))}
        </div>
      )}
      {view === 'day' ? (
        <div key={date} className={`dayswipe ${slide ? `slide-${slide}` : ''}`} {...daySwipe}>
          {loading && !rows.length ? <p className="muted">Loading…</p> : <TimeGrid days={[date]} byDay={byDay} tasksByDay={tasksByDay} now={now} onOpen={(b) => setOpenKey(b.key)} onDay={goDay} onTask={setTaskOpen} />}
          {!loading && !(byDay[date] || []).length && !(tasksByDay[date] || []).length && <p className="muted">No classes on this day.</p>}
        </div>
      ) : loading && !rows.length ? <p className="muted">Loading…</p> : (
        <div key={view} className={`viewfade calswipe ${loading ? 'busy' : ''}`} {...swipe}>
          {view === 'month'
            ? <MonthGrid date={date} byDay={byDay} tasksByDay={tasksByDay} now={now} onDay={goDay} />
            : <TimeGrid days={weekDays()} byDay={byDay} tasksByDay={tasksByDay} now={now} onOpen={(b) => setOpenKey(b.key)} onDay={goDay} onTask={setTaskOpen} />}
        </div>
      )}
      <p className="legend muted">Tap a class to mark attendance, or a ⚑ deadline to edit it. Cancelled classes are struck through. Swipe the calendar to change the {view}.</p>

      {open && createPortal(
        <div className="backdrop" onClick={() => setOpenKey(null)}>
          <ClassSheet
            key={open.key} block={open} semester={semester} onMark={mark} onClose={() => setOpenKey(null)}
            loadImpact={loadImpact} planCancel={planCancel} doCancel={doCancel}
            onRestore={(ids) => setStatus(open, 'scheduled', ids)} onDeleteExtra={() => deleteExtra(open)}
            onSwap={SHOW_SWAP && !open.isExtra && subjects.length > 1 ? () => { setNote(''); setExtra({ swapOf: open }); setOpenKey(null) } : null}
          />
        </div>,
        document.body
      )}
      {taskOpen && <TaskModal task={taskOpen} subjects={subjects} onClose={() => setTaskOpen(null)} onChanged={() => setReload((r) => r + 1)} />}
      {extra && createPortal(
        <div className="backdrop" onClick={() => setExtra(null)}>
          <ExtraClassForm
            semester={semester} subjects={subjects} swapOf={extra.swapOf}
            defaults={extra.swapOf ? { date: extra.swapOf.date, start: extra.swapOf.start, end: extra.swapOf.end, room: extra.swapOf.room } : { date }}
            onDone={(m) => { setExtra(null); setNote(m); setReload(reload + 1) }}
            onCancel={() => setExtra(null)}
          />
        </div>,
        document.body
      )}
    </section>
  )
}
