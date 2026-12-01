-- Alle beim Prüfen aufgenommenen Fotos am Produkt aufbewahren (privater Speicher, nur für angemeldete Nutzer).
insert into storage.buckets (id, name, public)
values ('scan-photos', 'scan-photos', false)
on conflict (id) do nothing;

create policy "scan-fotos lesen" on storage.objects for select to authenticated using (bucket_id = 'scan-photos');
create policy "scan-fotos hochladen" on storage.objects for insert to authenticated with check (bucket_id = 'scan-photos');

create table if not exists public.product_photos (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  path text not null unique,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists product_photos_product_idx on public.product_photos (product_id, created_at desc);

alter table public.product_photos enable row level security;
create policy "produktfotos lesen" on public.product_photos for select to authenticated using (true);
create policy "produktfotos anlegen" on public.product_photos for insert to authenticated with check (true);
create policy "eigene produktfotos löschen" on public.product_photos for delete to authenticated using (created_by = auth.uid());
