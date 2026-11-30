-- Posteingang: neue und schon geöffnete Mails unterscheiden
alter table public.inbound_emails add column if not exists opened_at timestamptz;
