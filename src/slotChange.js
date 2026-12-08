import { toMin, toHHMM, addDays, mondayOf } from './dateUtils.js'
import { hhmm } from './config.js'

// ---------------------------------------------------------------------------------------------
// Changing a weekly class (time, weekday, number of sessions, subject) or deleting it.
// These are pure functions: they work out WHAT would change and give counts for a preview.
// Rules for attendance marks (agreed with the user):
//  - Same number of sessions: marks stay (also when the class moves to another weekday).
//  - Fewer sessions: the extra sessions and their marks go. If the marks on the class disagree
//    (one Present and one Absent), the marks on the sessions that stay are cleared (left blank).
//  - More sessions: the new sessions start blank, the old ones keep their marks.
//  - Subject changed or class deleted: the old sessions and their marks are removed.
//  - Remarks follow the class to its new date / time / subject.
// ---------------------------------------------------------------------------------------------

const realMark = (r) => {
  const a = Array.isArray(r.attendance) ? r.attendance[0] : r.attendance
  return a && a.status ? a.status : null
}

const raw = (t) => (String(t).length === 5 ? `${t}:00` : String(t)) // 09:00 -> 09:00:00, as the database stores it

// The same class on another weekday of the same Monday-to-Sunday week.
export function moveDate(date, weekday) {
  return addDays(mondayOf(date), (weekday + 6) % 7)
}

export function partTimes(start, end, n, i) {
  const s = toMin(start)
  const len = (toMin(end) - s) / n
  return {
    start_time: toHHMM(s + Math.round(i * len)),
    end_time: i === n - 1 ? end : toHHMM(s + Math.round((i + 1) * len)),
  }
}

const empty = () => ({
  updates: [], inserts: [], deleteIds: [], clearMarkIds: [], remarkMoves: [],
  summary: { classes: 0, sessionsChanged: 0, added: 0, removed: 0, kept: 0, removedMarks: 0, cleared: 0 },
})

// scope.from = first date that is changed; null = the whole semester (past classes too).
export function inScope(rows, scope) {
  return rows.filter((r) => !r.is_extra && (!scope || !scope.from || r.session_date >= scope.from))
}

function byDate(rows) {
  const m = new Map()
  for (const r of rows) { if (!m.has(r.session_date)) m.set(r.session_date, []); m.get(r.session_date).push(r) }
  for (const g of m.values()) g.sort((a, b) => a.part - b.part)
  return m
}

// slot: the weekly class before the edit. vals: { subjectId, weekday, start, end, sessions, room, faculty }
export function planSlotChange(rows, slot, vals, scope) {
  const out = empty()
  const S = out.summary
  const n = vals.sessions
  const subjectChanged = vals.subjectId !== slot.subject_id
  const dayChanged = vals.weekday !== slot.weekday
  for (const [date, g] of byDate(inScope(rows, scope))) {
    const newDate = dayChanged ? moveDate(date, vals.weekday) : date
    const m = g.length
    const oldStartRaw = g.map((r) => raw(r.start_time)).sort()[0]
    const base = g[0]
    const baseStatus = (st) => (st === 'holiday' && newDate !== date ? 'scheduled' : st)
    const mk = (i, extra = {}) => ({
      user_id: base.user_id, semester_id: base.semester_id, slot_id: base.slot_id, subject_id: vals.subjectId,
      google_event_id: subjectChanged ? null : base.google_event_id, part: i + 1, session_date: newDate,
      status: baseStatus(base.status), is_extra: false, room: vals.room, faculty: vals.faculty,
      ...('experiential' in base ? { experiential: Boolean(base.experiential) } : {}),
      ...partTimes(vals.start, vals.end, n, i), ...extra,
    })
    let changed = false

    if (subjectChanged) {
      // The old class is gone: its sessions and marks are removed, the new subject's sessions start blank.
      g.forEach((r) => { out.deleteIds.push(r.id); if (realMark(r)) S.removedMarks += 1 })
      S.removed += m
      for (let i = 0; i < n; i++) { out.inserts.push(mk(i)); S.added += 1 }
      changed = true
    } else {
      const keep = g.slice(0, Math.min(m, n))
      const dropped = g.slice(n)
      const marks = g.map(realMark).filter(Boolean)
      const conflict = marks.includes('present') && marks.includes('absent')
      keep.forEach((r, i) => {
        const want = { session_date: newDate, room: vals.room, faculty: vals.faculty, ...partTimes(vals.start, vals.end, n, i) }
        const diff = {}
        if (r.session_date !== want.session_date) diff.session_date = want.session_date
        if (hhmm(r.start_time) !== want.start_time) diff.start_time = want.start_time
        if (hhmm(r.end_time) !== want.end_time) diff.end_time = want.end_time
        if ((r.room || '') !== want.room) diff.room = want.room
        if ((r.faculty || '') !== want.faculty) diff.faculty = want.faculty
        if (dayChanged && r.status === 'holiday') diff.status = 'scheduled'
        if (Object.keys(diff).length) { out.updates.push({ id: r.id, diff }); S.sessionsChanged += 1; changed = true }
      })
      if (dropped.length) {
        changed = true
        dropped.forEach((r) => { out.deleteIds.push(r.id); if (realMark(r)) S.removedMarks += 1 })
        S.removed += dropped.length
        if (conflict) keep.forEach((r) => { if (realMark(r)) { out.clearMarkIds.push(r.id); S.cleared += 1 } })
      }
      for (let i = m; i < n; i++) { out.inserts.push(mk(i)); S.added += 1; changed = true }
      keep.forEach((r) => { if (realMark(r) && !out.clearMarkIds.includes(r.id)) S.kept += 1 })
    }

    if (changed) S.classes += 1
    const startChanged = hhmm(oldStartRaw) !== vals.start
    if (subjectChanged || newDate !== date || startChanged) {
      out.remarkMoves.push({ subjectId: slot.subject_id, date, start: oldStartRaw, to: { subjectId: vals.subjectId, date: newDate, start: `${vals.start}:00` } })
    }
  }
  return out
}

export function planSlotDelete(rows, scope) {
  const out = empty()
  for (const [, g] of byDate(inScope(rows, scope))) {
    g.forEach((r) => { out.deleteIds.push(r.id); if (realMark(r)) out.summary.removedMarks += 1 })
    out.summary.removed += g.length
    out.summary.classes += 1
  }
  return out
}

export function combine(plans) {
  const S = { classes: 0, sessionsChanged: 0, added: 0, removed: 0, kept: 0, removedMarks: 0, cleared: 0 }
  for (const p of plans) for (const k of Object.keys(S)) S[k] += p.summary[k]
  return S
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// Lines for the preview window.
export function describe(S, deleting) {
  const lines = []
  if (deleting) {
    lines.push(`${plural(S.removed, 'session', 'sessions')} on ${plural(S.classes, 'day', 'days')} would be deleted.`)
    lines.push(`${plural(S.removedMarks, 'attendance mark', 'attendance marks')} would be removed with them.`)
    return lines
  }
  if (!S.classes) return ['Nothing would change for the dates you chose.']
  lines.push(`${plural(S.classes, 'class day', 'class days')} would change.`)
  if (S.added) lines.push(`${plural(S.added, 'session', 'sessions')} added, left blank (not marked).`)
  if (S.removed) lines.push(`${plural(S.removed, 'session', 'sessions')} removed${S.removedMarks ? `, with ${plural(S.removedMarks, 'attendance mark', 'attendance marks')}` : ''}.`)
  lines.push(`${plural(S.kept, 'attendance mark', 'attendance marks')} kept.`)
  if (S.cleared) lines.push(`${plural(S.cleared, 'attendance mark', 'attendance marks')} cleared and left blank, because the marks on the class did not agree.`)
  return lines
}
