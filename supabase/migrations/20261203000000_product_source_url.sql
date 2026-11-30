-- Seite beim Hersteller/Händler, auf der die Produktangaben gefunden wurden (wird in der App verlinkt)
alter table public.products add column if not exists source_url text;
