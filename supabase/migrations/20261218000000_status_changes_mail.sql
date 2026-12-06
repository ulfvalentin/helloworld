-- Nach Regeln aus einer Mail werden alle Produkte des Herstellers für Admins zum Prüfen markiert, mit Hinweis auf die Mail
-- und einer Zusammenfassung der Regeln.
alter table public.product_status_changes
  add column if not exists kind text not null default 'aenderung' check (kind in ('aenderung', 'pruefen')),
  add column if not exists mail_id uuid references public.inbound_emails (id) on delete set null,
  add column if not exists summary text;
