// Supabase Edge Function "class-reminders".
// Runs every minute (see supabase/phase7_schedule.sql). Sends a push notification
// about 5 minutes before each class, with Present / Absent buttons on the phone, and one
// morning reminder when classes from the day before are still not marked.
// Needs these secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, CRON_SECRET.
import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// Shown in the test notification, so you can see which copy of this function is deployed.
const VERSION = 'v3-pending-reminder'

const MINUTES_BEFORE = 5 // remind when the class starts within this many minutes
const LATE_GRACE = 3 // still remind if the class started up to this many minutes ago
const PENDING_AT = 8 * 60 // morning reminder time (IST); it is still sent up to 2 hours late if a run was missed

const hhmmToMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
const hhmm = (t: string) => t.slice(0, 5)

function nowIST() {
  const d = new Date(Date.now() + 5.5 * 3600 * 1000)
  return { date: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  webpush.setVapidDetails(
    Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@example.com',
    Deno.env.get('VAPID_PUBLIC_KEY')!,
    Deno.env.get('VAPID_PRIVATE_KEY')!,
  )

  // Send to every saved phone of one user; forget phones that no longer exist.
  async function sendTo(userId: string, payload: Record<string, unknown>) {
    const { data: subs } = await admin.from('push_subscriptions').select('*').eq('user_id', userId)
    let sent = 0
    for (const s of subs || []) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload), { TTL: 300, urgency: 'high' },
        )
        sent++
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode
        if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', s.id)
      }
    }
    return sent
  }

  const secret = Deno.env.get('CRON_SECRET')
  const isCron = Boolean(secret) && req.headers.get('x-cron-secret') === secret

  // A signed-in user asking for a test notification (from the Phone setup screen).
  if (!isCron) {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
    const { data } = token ? await admin.auth.getUser(token) : { data: { user: null } }
    if (!data?.user) return json({ error: 'Not allowed' }, 401)
    const sent = await sendTo(data.user.id, {
      title: 'Test notification', body: `Class reminders are working on this phone. Experiential classes get no reminder. (${VERSION})`, tag: 'cap-test',
    })
    return json({ sent, version: VERSION })
  }

  // Once a day per person: yesterday's classes that are still not marked.
  async function remindPending(today: string) {
    const yesterday = new Date(new Date(`${today}T00:00:00Z`).getTime() - 864e5).toISOString().slice(0, 10)
    const { data: rows } = await admin.from('sessions')
      .select('id, user_id, google_event_id, experiential, attendance(status)')
      .eq('status', 'scheduled').eq('session_date', yesterday)
    const perUser = new Map<string, Set<string>>()
    for (const r of rows || []) {
      if (r.experiential === true || (Array.isArray(r.attendance) ? r.attendance.length : r.attendance)) continue
      perUser.set(r.user_id, (perUser.get(r.user_id) || new Set<string>()).add(r.google_event_id || r.id))
    }
    if (!perUser.size) return 0
    const { data: done } = await admin.from('pending_reminders').select('user_id').eq('sent_on', today)
    const doneIds = new Set((done || []).map((d) => d.user_id))
    let sent = 0
    for (const [userId, classes] of perUser) {
      if (doneIds.has(userId)) continue
      const { error: lockError } = await admin.from('pending_reminders').insert({ user_id: userId, sent_on: today })
      if (lockError) continue
      const n = classes.size
      sent += await sendTo(userId, {
        title: 'Attendance not marked',
        body: `${n} class${n === 1 ? '' : 'es'} from yesterday ${n === 1 ? 'is' : 'are'} not marked yet. Tap to mark ${n === 1 ? 'it' : 'them'}.`,
        tag: 'cap-pending', view: 'pending', url: '/?go=pending',
      })
    }
    return sent
  }

  // Scheduled run: find classes starting soon.
  const now = nowIST()
  const { data: rows, error } = await admin.from('sessions')
    .select('id, user_id, google_event_id, start_time, end_time, room, reminder_sent_at, experiential, subjects(name), attendance(status)')
    .eq('status', 'scheduled').eq('session_date', now.date)
  if (error) return json({ error: error.message }, 500)

  // One class can have several sessions (e.g. a 2-hour lab): remind once per class.
  const groups = new Map<string, typeof rows>()
  for (const r of rows || []) {
    const key = `${r.user_id}|${r.google_event_id || r.id}`
    groups.set(key, [...(groups.get(key) || []), r])
  }

  let reminded = 0
  let skippedExperiential = 0
  for (const list of groups.values()) {
    if (list.some((r) => r.reminder_sent_at)) continue
    const start = Math.min(...list.map((r) => hhmmToMin(r.start_time)))
    const diff = start - now.minutes
    if (diff > MINUTES_BEFORE || diff < -LATE_GRACE) continue

    // Experiential classes need no attendance, so they get no reminder (only the sessions that are not experiential can).
    const unmarked = list.filter((r) => r.experiential !== true && !(Array.isArray(r.attendance) ? r.attendance.length : r.attendance))
    if (list.some((r) => r.experiential === true)) skippedExperiential += list.filter((r) => r.experiential === true).length
    const first = list[0]
    const ids = list.map((r) => r.id)
    if (unmarked.length) {
      const startStr = hhmm([...list].sort((a, b) => a.start_time.localeCompare(b.start_time))[0].start_time)
      const endStr = hhmm([...list].sort((a, b) => b.end_time.localeCompare(a.end_time))[0].end_time)
      const subject = (Array.isArray(first.subjects) ? first.subjects[0]?.name : first.subjects?.name) || 'Class'
      await sendTo(first.user_id, {
        title: `${subject} at ${startStr}`,
        body: `${startStr}–${endStr}${first.room ? ` · ${first.room}` : ''}. Tap Present or Absent.`,
        subject, sessionIds: unmarked.map((r) => r.id), tag: `class-${first.google_event_id || first.id}`,
      })
      reminded++
    }
    await admin.from('sessions').update({ reminder_sent_at: new Date().toISOString() }).in('id', ids)
  }
  const pendingSent = now.minutes >= PENDING_AT && now.minutes < PENDING_AT + 120 ? await remindPending(now.date) : 0
  return json({ ok: true, version: VERSION, reminded, skippedExperiential, pendingSent })
})
