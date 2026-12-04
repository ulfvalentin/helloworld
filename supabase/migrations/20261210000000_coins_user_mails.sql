-- Wheat Shield Coins und „Meine E-Mails“.
-- Eigenständig ausführbar (legt die Admin-Prüfung an, falls sie noch fehlt).

create table if not exists public.app_admins (email text primary key);
alter table public.app_admins enable row level security;
insert into public.app_admins (email) values ('an.feevalentin@gmail.com'), ('uvalentin@proton.me') on conflict do nothing;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_admins a where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;
grant execute on function public.is_admin() to authenticated;

-- 1) Weitergeleitete Mails: Admins sehen alle, jeder sieht die eigenen (mit Status: neu / erledigt / verworfen)
alter table public.inbound_emails enable row level security;
drop policy if exists "posteingang lesen" on public.inbound_emails;
drop policy if exists "posteingang lesen (admins)" on public.inbound_emails;
drop policy if exists "posteingang lesen (eigene + admins)" on public.inbound_emails;
create policy "posteingang lesen (eigene + admins)" on public.inbound_emails for select to authenticated
  using (public.is_admin() or forwarded_by = auth.uid());
drop policy if exists "posteingang bearbeiten" on public.inbound_emails;
drop policy if exists "posteingang bearbeiten (admins)" on public.inbound_emails;
create policy "posteingang bearbeiten (admins)" on public.inbound_emails for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 2) Coins: nur die Datenbank vergibt sie (kein Schreibrecht für die App)
create table if not exists public.coin_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  amount int not null check (amount > 0),
  reason text not null check (reason in ('scan', 'email')),
  ref text not null,
  created_at timestamptz not null default now(),
  unique (user_id, reason, ref)
);
create index if not exists coin_events_user_idx on public.coin_events (user_id, created_at desc);
alter table public.coin_events enable row level security;
drop policy if exists "coins lesen" on public.coin_events;
create policy "coins lesen" on public.coin_events for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- +1 Coin für jedes neu angelegte Produkt (mit Namen), höchstens 10 Coins pro Nutzer und Tag
create or replace function public.coin_for_product() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.created_by is not null and btrim(coalesce(new.name, '')) <> ''
     and (select count(*) from public.coin_events e where e.user_id = new.created_by and e.reason = 'scan' and e.created_at >= date_trunc('day', now())) < 10 then
    insert into public.coin_events (user_id, amount, reason, ref) values (new.created_by, 1, 'scan', new.id::text) on conflict do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists coin_for_product on public.products;
create trigger coin_for_product after insert on public.products for each row execute function public.coin_for_product();

-- +10 Coins, wenn eine weitergeleitete Mail von einem Admin übernommen wurde (Status „erledigt“)
create or replace function public.coin_for_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'erledigt' and old.status is distinct from 'erledigt' and new.forwarded_by is not null then
    insert into public.coin_events (user_id, amount, reason, ref) values (new.forwarded_by, 10, 'email', new.id::text) on conflict do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists coin_for_email on public.inbound_emails;
create trigger coin_for_email after update of status on public.inbound_emails for each row execute function public.coin_for_email();

-- Startguthaben: bisherige Produkte und bereits übernommene Mails zählen nachträglich
insert into public.coin_events (user_id, amount, reason, ref, created_at)
  select created_by, 1, 'scan', id::text, created_at from public.products where created_by is not null
  on conflict do nothing;
insert into public.coin_events (user_id, amount, reason, ref, created_at)
  select forwarded_by, 10, 'email', id::text, coalesce(handled_at, received_at) from public.inbound_emails where status = 'erledigt' and forwarded_by is not null
  on conflict do nothing;

-- Kontostand des angemeldeten Nutzers
create or replace function public.my_coins() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0)::bigint from public.coin_events where user_id = auth.uid()
$$;
grant execute on function public.my_coins() to authenticated;
