import { supabase } from './supabaseClient.js'

const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o }
const must = (r) => { if (r.error) throw r.error }

// Carries out a plan made by planSlotChange / planSlotDelete.
export async function applySlotPlan(plan) {
  for (const ids of chunks(plan.clearMarkIds, 100)) must(await supabase.from('attendance').delete().in('session_id', ids))
  // Remarks follow the class (before the old sessions disappear). A missing remarks table is not an error here.
  for (const mv of plan.remarkMoves) {
    await supabase.from('class_remarks')
      .update({ subject_id: mv.to.subjectId, class_date: mv.to.date, class_start: mv.to.start })
      .eq('subject_id', mv.subjectId).eq('class_date', mv.date).eq('class_start', mv.start)
  }
  const groups = new Map()
  for (const u of plan.updates) {
    const k = JSON.stringify(u.diff)
    if (!groups.has(k)) groups.set(k, { diff: u.diff, ids: [] })
    groups.get(k).ids.push(u.id)
  }
  for (const g of groups.values()) for (const ids of chunks(g.ids, 100)) must(await supabase.from('sessions').update(g.diff).in('id', ids))
  for (const ids of chunks(plan.deleteIds, 100)) must(await supabase.from('sessions').delete().in('id', ids))
  for (const rows of chunks(plan.inserts, 400)) must(await supabase.from('sessions').insert(rows))
}
