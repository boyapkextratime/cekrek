-- Run once in Supabase SQL Editor for projects that already applied schema.sql.
alter table public.admin_logs
  drop constraint if exists admin_logs_action_check;

alter table public.admin_logs
  add constraint admin_logs_action_check
  check (action in ('CREATE_ACCOUNT', 'RESET_PASSWORD', 'DELETE_ACCOUNT'));
