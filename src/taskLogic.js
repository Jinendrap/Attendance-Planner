import { addDays, toMin } from './dateUtils.js'

const dayNum = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000) }

export const KIND_LABEL = { task: 'Task', assignment: 'Assignment', test: 'Test' }
export const timeOf = (t) => (t && t.due_time ? t.due_time.slice(0, 5) : '')

// Open tasks are grouped by urgency; finished ones go last.
// A task due today with a time that has already passed counts as overdue (pass nowMin = minutes since midnight).
export function groupTasks(tasks, today, nowMin = null) {
  const g = { overdue: [], today: [], soon: [], later: [], nodate: [], done: [] }
  const soonEnd = addDays(today, 7)
  for (const t of tasks) {
    const tm = timeOf(t)
    if (t.done) g.done.push(t)
    else if (!t.due_date) g.nodate.push(t)
    else if (t.due_date < today) g.overdue.push(t)
    else if (t.due_date === today) (nowMin !== null && tm && toMin(tm) < nowMin ? g.overdue : g.today).push(t)
    else if (t.due_date <= soonEnd) g.soon.push(t)
    else g.later.push(t)
  }
  const byDue = (a, b) => a.due_date.localeCompare(b.due_date) || (timeOf(a) || '99:99').localeCompare(timeOf(b) || '99:99') || a.created_at.localeCompare(b.created_at)
  for (const k of ['overdue', 'today', 'soon', 'later']) g[k].sort(byDue)
  g.nodate.sort((a, b) => a.created_at.localeCompare(b.created_at))
  g.done.sort((a, b) => (b.done_at || '').localeCompare(a.done_at || ''))
  return g
}

export function dueLabel(due, today) {
  if (!due) return 'No deadline'
  const n = dayNum(due) - dayNum(today)
  if (n === 0) return 'Due today'
  if (n === 1) return 'Due tomorrow'
  if (n > 1) return `Due in ${n} days`
  return `Overdue by ${-n} day${n === -1 ? '' : 's'}`
}

export const SQL_HINT = 'If you have not yet, run phase13_task_time_test.sql in Supabase, then refresh.'
