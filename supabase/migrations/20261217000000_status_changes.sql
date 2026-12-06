-- Nach neuen Hersteller-Regeln werden alle Produkte neu bewertet. Änderungen der Einstufung werden hier festgehalten,
-- damit Admins sie in der Datenbank gekennzeichnet sehen, bis sie das Produkt angesehen haben.
create table if not exists public.product_status_changes (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  old_status text not null,
  new_status text not null,
  old_pending boolean not null default false,
  new_pending boolean not null default false,
  reason text not null,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index if not exists product_status_changes_open_idx on public.product_status_changes (product_id) where seen_at is null;
alter table public.product_status_changes enable row level security;
drop policy if exists "einstufungs-aenderungen lesen (admins)" on public.product_status_changes;
create policy "einstufungs-aenderungen lesen (admins)" on public.product_status_changes for select to authenticated using (public.is_admin());
drop policy if exists "einstufungs-aenderungen anlegen (admins)" on public.product_status_changes;
create policy "einstufungs-aenderungen anlegen (admins)" on public.product_status_changes for insert to authenticated with check (public.is_admin());
drop policy if exists "einstufungs-aenderungen bearbeiten (admins)" on public.product_status_changes;
create policy "einstufungs-aenderungen bearbeiten (admins)" on public.product_status_changes for update to authenticated using (public.is_admin()) with check (public.is_admin());
