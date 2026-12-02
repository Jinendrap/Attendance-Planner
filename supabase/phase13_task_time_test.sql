-- Phase 13: optional due time on tasks, and the "test" type.
-- Run once in the Supabase SQL Editor (New query > paste > Run). Safe to run again.

alter table public.tasks
  add column if not exists due_time time;

alter table public.tasks drop constraint if exists tasks_kind_check;
alter table public.tasks
  add constraint tasks_kind_check check (kind in ('task', 'assignment', 'test'));

-- Safety check: should list due_time, and the constraint should mention 'test'.
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'tasks' and column_name = 'due_time';
select conname, pg_get_constraintdef(oid) as definition from pg_constraint
 where conrelid = 'public.tasks'::regclass and conname = 'tasks_kind_check';
