import { toMin, toHHMM, weekdayOf, addDays } from './dateUtils.js'

export function timeError(start, end) {
  const ok = (t) => /^\d{2}:\d{2}$/.test(t) && toMin(t) < 24 * 60
  if (!ok(start) || !ok(end)) return 'Pick a start and end time.'
  if (toMin(end) <= toMin(start)) return 'The end time must be after the start time.'
  return ''
}

export function generateSessions({ slotId, subjectId, semesterId, weekday, start, end, n, room, faculty, from, to }) {
  const rows = []
  const len = (toMin(end) - toMin(start)) / n
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (weekdayOf(d) !== weekday) continue
    for (let i = 0; i < n; i++) {
      rows.push({
        semester_id: semesterId, slot_id: slotId, subject_id: subjectId, session_date: d, part: i + 1,
        start_time: toHHMM(toMin(start) + Math.round(i * len)),
        end_time: i === n - 1 ? end : toHHMM(toMin(start) + Math.round((i + 1) * len)),
        room, faculty,
      })
    }
  }
  return rows
}
