-- Nutzungsstatistik: welche Funktionen wie oft genutzt werden. Jeder Nutzer schreibt nur eigene Ereignisse,
-- lesen dürfen nur Admins (Statistik-Seite in der App).
create table if not exists public.usage_events (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null default auth.uid(),
  event text not null,
  props jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists usage_events_time_idx on public.usage_events (created_at desc);
alter table public.usage_events enable row level security;
create policy "eigene ereignisse schreiben" on public.usage_events for insert to authenticated with check (user_id = auth.uid());
create policy "statistik lesen (admins)" on public.usage_events for select to authenticated using (public.is_admin());

-- Für die Statistik: E-Mail-Adressen zu den Nutzer-IDs (nur Admins)
create or replace function public.usage_users()
returns table (id uuid, email text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email::text from auth.users u where public.is_admin()
$$;
grant execute on function public.usage_users() to authenticated;
