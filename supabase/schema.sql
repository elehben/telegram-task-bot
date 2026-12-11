-- Telegram Daily Task & Reminder Bot schema
-- Run this in your Supabase SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  chat_id bigint not null,
  title text not null,
  notes text,
  due_at timestamptz,
  is_done boolean not null default false,
  reminded boolean not null default false,
  reminded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes for fast per-chat task listing and due reminder polling
create index if not exists idx_tasks_chat_done_due
  on public.tasks (chat_id, is_done, due_at);

create index if not exists idx_tasks_remind_due
  on public.tasks (is_done, reminded, due_at)
  where is_done = false and reminded = false and due_at is not null;

-- Keep updated_at current automatically
create or replace function public.set_tasks_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_tasks_updated_at on public.tasks;
create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row
  execute function public.set_tasks_updated_at();

-- Enable Row Level Security.
-- Note: SUPABASE_SERVICE_ROLE_KEY bypasses RLS on the server, while anon/authenticated
-- clients have no access without explicit policies.
alter table public.tasks enable row level security;

-- Per-chat preferences (e.g. selected Gemini model via /model)
create table if not exists public.chat_settings (
  chat_id bigint primary key,
  gemini_model text not null,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_chat_settings_updated_at on public.chat_settings;
create trigger trg_chat_settings_updated_at
  before update on public.chat_settings
  for each row
  execute function public.set_tasks_updated_at();

alter table public.chat_settings enable row level security;
