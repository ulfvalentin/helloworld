-- Bearbeiten nur für Admins; Standardnutzer legen Produkte an und schreiben Anmerkungen.
-- Eigenständig ausführbar (legt die Admin-Prüfung an, falls 20261206000000 noch fehlt).

create table if not exists public.app_admins (email text primary key);
alter table public.app_admins enable row level security;
insert into public.app_admins (email) values ('an.feevalentin@gmail.com'), ('uvalentin@proton.me') on conflict do nothing;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_admins a where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;
grant execute on function public.is_admin() to authenticated;

-- Produkte: anlegen darf jeder (Scan), ändern und löschen nur Admins
drop policy if exists "products ändern" on public.products;
create policy "products ändern (admins)" on public.products for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "eigene products löschen" on public.products;
create policy "products löschen (admins)" on public.products for delete to authenticated using (public.is_admin());

-- Herstellerbestätigungen: nur Admins tragen sie ein (Standardnutzer leiten Mails weiter oder schreiben Anmerkungen)
drop policy if exists "bestätigungen anlegen" on public.manufacturer_confirmations;
create policy "bestätigungen anlegen (admins)" on public.manufacturer_confirmations for insert to authenticated
  with check (public.is_admin() and created_by = auth.uid());
drop policy if exists "eigene bestätigungen löschen" on public.manufacturer_confirmations;
create policy "bestätigungen löschen (admins)" on public.manufacturer_confirmations for delete to authenticated using (public.is_admin());

-- Neue Produkte: Admins sehen, was noch nicht kontrolliert wurde (reviewed_at ist leer)
alter table public.products add column if not exists reviewed_at timestamptz;
update public.products set reviewed_at = coalesce(updated_at, now()) where reviewed_at is null; -- Bestand gilt als kontrolliert

create or replace function public.product_review_default() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Von Admins angelegte Produkte gelten sofort als kontrolliert, alle anderen warten auf eine Kontrolle
  new.reviewed_at := case when public.is_admin() then now() else null end;
  return new;
end;
$$;
drop trigger if exists product_review_default on public.products;
create trigger product_review_default before insert on public.products for each row execute function public.product_review_default();

-- Anmerkungen zu Produkten: jeder schreibt, Admins lesen alle, Nutzer sehen ihre eigenen
create table if not exists public.product_notes (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null default auth.uid(),
  author_email text,
  note text not null check (length(btrim(note)) > 0 and length(note) <= 2000),
  status text not null default 'neu' check (status in ('neu', 'erledigt')),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create index if not exists product_notes_product_idx on public.product_notes (product_id, created_at desc);
create index if not exists product_notes_status_idx on public.product_notes (status);
alter table public.product_notes enable row level security;
create policy "anmerkungen schreiben" on public.product_notes for insert to authenticated with check (author_id = auth.uid());
create policy "anmerkungen lesen" on public.product_notes for select to authenticated using (public.is_admin() or author_id = auth.uid());
create policy "anmerkungen bearbeiten (admins)" on public.product_notes for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "anmerkungen löschen (admins)" on public.product_notes for delete to authenticated using (public.is_admin());
