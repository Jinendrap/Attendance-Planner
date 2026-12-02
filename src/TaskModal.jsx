import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from './supabaseClient.js'
import { fmt } from './dateUtils.js'
import { KIND_LABEL, SQL_HINT, timeOf } from './taskLogic.js'
import useBackClose from './useBack.js'

// Edit window for one task, assignment or test: change it, tick it off, or delete it.
export default function TaskModal({ task, subjects, onClose, onChanged }) {
  const [f, setF] = useState({
    title: task.title, subject: task.subject_id || '', kind: task.kind, due: task.due_date || '', time: timeOf(task),
  })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  useBackClose(true, onClose)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function run(p, after) {
    setBusy(true); setMsg('')
    const r = await p
    setBusy(false)
    if (r.error) { setMsg(`Could not save. ${SQL_HINT}`); return }
    onChanged?.(); after?.()
  }
  const save = () => {
    const title = f.title.trim()
    if (!title) { setMsg('Give it a title.'); return }
    run(supabase.from('tasks').update({
      title, subject_id: f.subject || null, kind: f.kind, due_date: f.due || null, due_time: f.due && f.time ? f.time : null,
    }).eq('id', task.id), onClose)
  }
  const toggle = () => run(supabase.from('tasks').update({ done: !task.done, done_at: task.done ? null : new Date().toISOString() }).eq('id', task.id), onClose)
  const remove = () => { if (window.confirm(`Delete "${task.title}"?`)) run(supabase.from('tasks').delete().eq('id', task.id), onClose) }

  return createPortal(
    <div className="backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h3 style={{ marginTop: 0 }}>{KIND_LABEL[task.kind] || 'Task'}{task.due_date ? ` · ${fmt(task.due_date, { day: 'numeric', month: 'short' })}` : ''}{timeOf(task) ? ` · ${timeOf(task)}` : ''}</h3>
        <div className="formgrid">
          <label>Title<input type="text" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label>Subject
            <select value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })}>
              <option value="">General</option>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label>Type
            <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Date<input type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value, time: e.target.value ? f.time : '' })} /></label>
          <label>Time (optional)<input type="time" value={f.time} disabled={!f.due} onChange={(e) => setF({ ...f, time: e.target.value })} /></label>
        </div>
        {msg && <p className="error">{msg}</p>}
        <div className="row">
          <button onClick={save} disabled={busy}>Save</button>
          <button className="secondary" onClick={toggle} disabled={busy}>{task.done ? 'Mark not done' : 'Mark done'}</button>
          <button className="secondary danger" onClick={remove} disabled={busy}>Delete</button>
          <button className="secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
