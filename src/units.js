import { toMin } from './dateUtils.js'
import { hhmm } from './config.js'

// Attendance and course hours are counted in real class time (minutes), not in "sessions".
// A session is the unit you mark; its weight is its length: a 90-minute class counts 90, a 60-minute session counts 60.
export const minutesOf = (s) => {
  const d = toMin(hhmm(s.end_time)) - toMin(hhmm(s.start_time))
  return d > 0 ? d : 60 // a broken time range counts as one hour
}
// "1 h 30 min", "2 h", "45 min"
export const hm = (min) => {
  const t = Math.round(min)
  const h = Math.floor(t / 60)
  const m = t % 60
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`
}
// Short form for tight places: "1h 30m"
export const hmShort = (min) => {
  const t = Math.round(min)
  const h = Math.floor(t / 60)
  const m = t % 60
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`
}
export const toHours = (min) => Math.round((min / 60) * 100) / 100
