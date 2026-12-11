-- Run this once in Supabase Dashboard → SQL Editor.
create table if not exists public.app_users (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9][a-z0-9._-]{2,29}$'),
  role text not null check (role in ('CS', 'MASTER', 'GM')),
  active boolean not null default true,
  must_change_password boolean not null default true,
  session_version integer not null default 1,
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.check_logs (
  id bigint generated always as identity primary key,
  user_id uuid references public.app_users(id) on delete set null,
  username text not null,
  holder_name text not null default '',
  bank text not null default '',
  account_last4 text not null default '',
  api_name text not null default '',
  result text not null,
  score numeric(4,2),
  created_at timestamptz not null default now()
);

create table if not exists public.admin_logs (
  id bigint generated always as identity primary key,
  actor_user_id uuid references public.app_users(id) on delete set null,
  actor_username text not null,
  actor_role text not null check (actor_role in ('MASTER', 'GM')),
  action text not null check (action in ('CREATE_ACCOUNT', 'RESET_PASSWORD', 'DELETE_ACCOUNT')),
  target_user_id uuid references public.app_users(id) on delete set null,
  target_username text not null,
  target_role text not null check (target_role in ('CS', 'MASTER')),
  created_at timestamptz not null default now()
);

-- Also upgrades an earlier app_users table if it was created before role sessions were added.
alter table public.app_users
  add column if not exists session_version integer not null default 1;

create index if not exists check_logs_created_at_idx on public.check_logs (created_at desc);
create index if not exists check_logs_user_id_idx on public.check_logs (user_id, created_at desc);
create index if not exists admin_logs_created_at_idx on public.admin_logs (created_at desc);
create index if not exists admin_logs_target_idx on public.admin_logs (target_role, action, created_at desc);

alter table public.app_users enable row level security;
alter table public.check_logs enable row level security;
alter table public.admin_logs enable row level security;
revoke all on public.app_users from anon, authenticated;
revoke all on public.check_logs from anon, authenticated;
revoke all on public.admin_logs from anon, authenticated;
grant all on public.app_users to service_role;
grant all on public.check_logs to service_role;
grant all on public.admin_logs to service_role;
grant usage, select on sequence public.check_logs_id_seq to service_role;
grant usage, select on sequence public.admin_logs_id_seq to service_role;
