import { supabase } from './supabaseClient.js'
import { fetchAllSessions, withQueue } from './attendance.js'
import { buildDashboard } from './engine.js'
import { nowIST, toMin, addDays, fmt } from './dateUtils.js'
import { toBlocks } from './calendarLogic.js'

// The numbers on the back of the ID card: overall attendance and the next class.
export async function loadCardStats(semester) {
  const now = nowIST()
  const [subjects, all, ahead] = await Promise.all([
    supabase.from('subjects').select('*').eq('semester_id', semester.id),
    fetchAllSessions(semester.id),
    supabase.from('sessions').select('*, subjects(name, colour), attendance(status, reason)')
      .eq('semester_id', semester.id).eq('status', 'scheduled').gte('session_date', now.date)
      .order('session_date').order('start_time').limit(30),
  ])
  if (subjects.error || ahead.error) throw new Error('Could not load')
  const overall = buildDashboard(subjects.data, all, semester.overall_required_pct, now).overall
  const next = toBlocks(withQueue(ahead.data))
    .filter((b) => b.date > now.date || toMin(b.start) > now.minutes)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))[0]
  const day = !next ? '' : next.date === now.date ? 'Today' : next.date === addDays(now.date, 1) ? 'Tomorrow' : fmt(next.date, { weekday: 'short', day: 'numeric', month: 'short' })
  return {
    pct: overall.pct,
    state: overall.state,
    required: overall.required,
    next: next ? { subject: next.subject, when: `${day} · ${next.start}` } : null,
  }
}
