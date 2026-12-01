-- Admins: nur sie sehen weitergeleitete Mails, geben Herstellerbestätigungen frei und legen Hersteller-Regeln an.
create table if not exists public.app_admins (email text primary key);
alter table public.app_admins enable row level security; -- kein Zugriff von außen, nur über is_admin()
insert into public.app_admins (email) values ('an.feevalentin@gmail.com'), ('uvalentin@proton.me') on conflict do nothing;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_admins a where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;
grant execute on function public.is_admin() to authenticated;

-- Posteingang nur für Admins
drop policy if exists "posteingang lesen" on public.inbound_emails;
drop policy if exists "posteingang bearbeiten" on public.inbound_emails;
create policy "posteingang lesen (admins)" on public.inbound_emails for select to authenticated using (public.is_admin());
create policy "posteingang bearbeiten (admins)" on public.inbound_emails for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Freigabe von Herstellerbestätigungen: bestehende gelten als freigegeben, neue von Nicht-Admins warten
alter table public.manufacturer_confirmations
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users (id) on delete set null;
update public.manufacturer_confirmations set approved_at = created_at where approved_at is null;

create or replace function public.confirmation_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.is_admin() then
    new.approved_at := now();
    new.approved_by := auth.uid();
  else
    new.approved_at := null;
    new.approved_by := null;
  end if;
  return new;
end;
$$;
drop trigger if exists confirmation_approval on public.manufacturer_confirmations;
create trigger confirmation_approval before insert on public.manufacturer_confirmations
  for each row execute function public.confirmation_approval();

drop policy if exists "bestätigungen freigeben (admins)" on public.manufacturer_confirmations;
create policy "bestätigungen freigeben (admins)" on public.manufacturer_confirmations for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Hersteller-Regeln (z. B. „Spuren werden immer ausgewiesen“), gelten für alle Produkte des Herstellers
create table if not exists public.manufacturer_rules (
  id uuid primary key default gen_random_uuid(),
  manufacturer text not null,
  domain text,
  rule text not null default 'spuren_ausgewiesen' check (rule in ('spuren_ausgewiesen')),
  quote text,
  source_url text,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.manufacturer_rules enable row level security;
create policy "regeln lesen" on public.manufacturer_rules for select to authenticated using (true);
create policy "regeln anlegen (admins)" on public.manufacturer_rules for insert to authenticated with check (public.is_admin());
create policy "regeln ändern (admins)" on public.manufacturer_rules for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "regeln löschen (admins)" on public.manufacturer_rules for delete to authenticated using (public.is_admin());
