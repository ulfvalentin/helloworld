-- Hersteller/Händler am Produkt: Domain als eindeutiges Merkmal und E-Mail für Rückfragen
-- (z. B. nach Ablauf der 6 Monate). Auch jede Bestätigung merkt sich die Domain des Absenders.
alter table public.products
  add column if not exists contact_domain text,
  add column if not exists contact_email text;
alter table public.manufacturer_confirmations
  add column if not exists contact_domain text;
create index if not exists products_contact_domain_idx on public.products (contact_domain);
