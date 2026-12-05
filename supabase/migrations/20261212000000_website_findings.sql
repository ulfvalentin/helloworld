-- Fundstellen: Wo wurde eine Glutenfrei-Aussage auf einer Hersteller-Website gefunden, und hat ein Admin sie als richtig
-- oder falsch bewertet? Die Bewertungen lenken spätere Suchen (bewährte Seiten zuerst, abgelehnte ignorieren).
create table if not exists public.website_findings (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products (id) on delete cascade,
  domain text not null,
  page_url text not null,
  statement text not null,
  decision text check (decision in ('bestaetigt', 'abgelehnt')),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists website_findings_domain_idx on public.website_findings (domain, decision);
alter table public.website_findings enable row level security;
drop policy if exists "fundstellen lesen" on public.website_findings;
create policy "fundstellen lesen" on public.website_findings for select to authenticated using (true);
drop policy if exists "fundstellen anlegen" on public.website_findings;
create policy "fundstellen anlegen" on public.website_findings for insert to authenticated with check (decision is null and created_by = auth.uid());
drop policy if exists "fundstellen bewerten (admins)" on public.website_findings;
create policy "fundstellen bewerten (admins)" on public.website_findings for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Nutzer dürfen die Aussage einer Hersteller-Website als wartende Bestätigung anlegen (ein Trigger setzt für sie
-- approved_at immer auf leer; erst ein Admin gibt frei). Alle anderen Bestätigungen legen weiter nur Admins an.
drop policy if exists "bestätigung aus website-fund anlegen" on public.manufacturer_confirmations;
create policy "bestätigung aus website-fund anlegen" on public.manufacturer_confirmations for insert to authenticated
  with check (confirms_gluten_free = true and contact = 'Hersteller-Website');
