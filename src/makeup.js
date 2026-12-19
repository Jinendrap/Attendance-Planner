import { addDays, toMin, weekdayOf } from './dateUtils.js'
import { hhmm } from './config.js'
import { hoursFor } from './hoursLogic.js'
import { minutesOf } from './units.js'
import { partTimes } from './slotChange.js'

// ---------------------------------------------------------------------------------------------
// Make-up classes. Classes that fall on a holiday are not hours. When that leaves a subject short of its
// credit hours, the lost class time is added again at the END, continuing the weekly timetable:
//  - How much: the smaller of "hours still missing from the credit hours" and "class time lost to holidays that extra
//    classes do not already cover". So a subject that is already over its credit hours gets nothing, classes cancelled by
//    hand are not replaced, and extra classes you (or an earlier run) already added count as covering the lost time.
//  - Where: after the subject's last class (and not before tomorrow), on the same weekdays and times as its weekly
//    classes, skipping holiday dates and any time another class already uses.
//  - They are added as extra classes (so the Calendar lets you delete one), unmarked, with the room and faculty of the weekly class.
//  - Running it again adds nothing, because the lost time is then covered.
// ---------------------------------------------------------------------------------------------
// lostOverride: { subjectId: minutes } to replace that amount instead of the holiday time (used when one class is cancelled by hand).
// useCovered: false skips the "extra classes already cover it" rule for that case.
export function planMakeups({ subjects, slots, sessions, holidays, today, semesterEnd, lostOverride = null, useCovered = true }) {
  const inHoliday = (d) => holidays.some((h) => d >= h.start_date && d <= h.end_date)
  const busy = new Map() // date -> [[start, end]] of classes that exist or are planned
  const addBusy = (d, a, b) => { if (!busy.has(d)) busy.set(d, []); busy.get(d).push([a, b]) }
  for (const s of sessions) if (s.status === 'scheduled') addBusy(s.session_date, toMin(hhmm(s.start_time)), toMin(hhmm(s.end_time)))

  const items = []
  const inserts = []
  for (const subject of subjects) {
    const mine = sessions.filter((s) => s.subject_id === subject.id)
    const allowedMin = hoursFor(subject.credits) * 60
    const sched = mine.filter((s) => s.status === 'scheduled').reduce((n, s) => n + minutesOf(s), 0)
    const lost = lostOverride && lostOverride[subject.id] != null ? lostOverride[subject.id] : mine.filter((s) => s.status === 'holiday').reduce((n, s) => n + minutesOf(s), 0)
    const covered = useCovered ? mine.filter((s) => s.status === 'scheduled' && s.is_extra).reduce((n, s) => n + minutesOf(s), 0) : 0
    const need = Math.min(allowedMin - sched, lost - covered)
    if (need <= 0) continue
    const mySlots = slots.filter((x) => x.subject_id === subject.id)
    if (!mySlots.length) { items.push({ subject, lostMin: lost, needMin: need, addMin: 0, rows: [], note: 'No weekly class was found for this subject, so nothing can be added.' }); continue }
    const lastDate = mine.reduce((m, s) => (s.session_date > m ? s.session_date : m), today)
    let d = addDays(lastDate > today ? lastDate : today, 1)
    const rows = []
    let added = 0
    for (let i = 0; i < 500 && added < need; i++, d = addDays(d, 1)) {
      if (inHoliday(d)) continue
      for (const slot of mySlots.filter((x) => x.weekday === weekdayOf(d)).sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)))) {
        if (added >= need) break
        const a = toMin(hhmm(slot.start_time)), b = toMin(hhmm(slot.end_time))
        if ((busy.get(d) || []).some(([x, y]) => a < y && b > x)) continue
        const n = slot.sessions_per_class
        for (let p = 0; p < n && added < need; p++) {
          const t = partTimes(hhmm(slot.start_time), hhmm(slot.end_time), n, p)
          rows.push({
            user_id: slot.user_id, semester_id: slot.semester_id, subject_id: subject.id, slot_id: null, google_event_id: null,
            part: p + 1, session_date: d, start_time: t.start_time, end_time: t.end_time,
            room: slot.room || '', faculty: slot.faculty || '', status: 'scheduled', is_extra: true,
          })
          added += toMin(t.end_time) - toMin(t.start_time)
        }
        addBusy(d, a, b)
      }
    }
    inserts.push(...rows)
    items.push({
      subject, lostMin: lost, needMin: need, addMin: added, rows,
      first: rows[0]?.session_date || null, last: rows[rows.length - 1]?.session_date || null,
      beyondEnd: Boolean(semesterEnd && rows.length && rows[rows.length - 1].session_date > semesterEnd),
      note: rows.length ? '' : 'No free date was found after the last class.',
    })
  }
  return { items, inserts }
}
