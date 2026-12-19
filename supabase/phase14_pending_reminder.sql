-- Phase 14: a daily reminder when yesterday's classes are still not marked.
-- Run once in the Supabase SQL Editor (New query > paste > Run). Safe to run again.
-- Then deploy the updated supabase/functions/class-reminders/index.ts (same function, same schedule).

-- One row per person per day, so the reminder is never sent twice. Only the reminder function (service role) uses it.
create table if not exists public.pending_reminders (
  user_id uuid not null references auth.users(id) on delete cascade,
  sent_on date not null,
  primary key (user_id, sent_on)
);
alter table public.pending_reminders enable row level security;

-- Safety check: pending_reminders should say "locked".
select c.relname as table_name,
  case when not c.relrowsecurity then 'PROBLEM: no row security'
       when exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) then 'has policies'
       else 'locked' end as status
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relname = 'pending_reminders';
