import { minutesOf, toHours } from './units.js'

// Course hours. A 4-credit subject is 60 hours (15 hours per credit); other credits scale the same way.
// Hours are counted from real class time (a 90-minute class is 1 h 30 min). About 20% of the hours (12 of 60) are experiential classes.

export const HOURS_PER_CREDIT = 15
export const DEFAULT_CREDITS = 4
export const hoursFor = (credits) => Math.round((Number(credits) || DEFAULT_CREDITS) * HOURS_PER_CREDIT)
export const experientialFor = (hours) => Math.round(hours * 0.2)

const real = (s) => {
  const a = Array.isArray(s.attendance) ? s.attendance[0] : s.attendance
  return Boolean(a)
}

// For each subject: how many hours are scheduled, how many are over the limit, and which ones can be removed.
// Only scheduled classes count (cancelled and holiday ones are not hours). The earliest classes are kept;
// the latest ones above the limit are the extras. A class that already has a Present/Absent mark is never removed.
// The scheduled classes of one subject in order, and which of them fall above the credit hours.
// Classes are counted in order; once the allowed minutes are used up, every later class is an extra.
export function capOf(subject, sessions) {
  const allowed = hoursFor(subject.credits)
  const mine = sessions
    .filter((s) => s.subject_id === subject.id && s.status === 'scheduled')
    .sort((a, b) => a.session_date.localeCompare(b.session_date) || String(a.start_time).localeCompare(String(b.start_time)) || (a.part || 0) - (b.part || 0))
  const extras = []
  let cum = 0
  for (const s of mine) { if (cum >= allowed * 60) extras.push(s); cum += minutesOf(s) }
  return { allowed, mine, extras, cum }
}

// Every unmarked class above its subject's credit hours. The dashboard, the leave planner and the clean-up all use this
// same list, so they always agree on which classes do not count.
export function extraSet(subjects, sessions) {
  const out = new Set()
  for (const sub of subjects) for (const s of capOf(sub, sessions).extras) if (!real(s)) out.add(s)
  return out
}

export function checkHours(subjects, sessions) {
  return subjects.map((subject) => {
    const { allowed, mine, extras, cum } = capOf(subject, sessions)
    const removable = extras.filter((s) => !real(s))
    const sum = (list) => list.reduce((n, s) => n + minutesOf(s), 0)
    const expMin = sum(mine.filter((s) => s.experiential))
    return {
      subject, allowed, scheduledMin: cum, scheduled: toHours(cum),
      over: extras.length, removable, removableMin: sum(removable), keptMarked: extras.length - removable.length,
      expMin, exp: toHours(expMin), expAllowed: experientialFor(allowed),
      firstExtra: removable[0]?.session_date || null, lastExtra: removable[removable.length - 1]?.session_date || null,
    }
  })
}
