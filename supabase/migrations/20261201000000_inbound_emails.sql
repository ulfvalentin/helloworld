-- Posteingang für weitergeleitete Hersteller-Mails.
-- Mails kommen über die Vercel-Funktion /api/inbound-email herein und werden nur über die Funktion
-- ingest_inbound_email abgelegt. Die Funktion prüft ein gemeinsames Geheimnis (steht hier in private.inbound_config
-- und als INBOUND_EMAIL_SECRET in Vercel) und nimmt nur Mails von Adressen an, die in der App ein Konto haben.
-- Angemeldete Nutzer sehen den Posteingang gemeinsam und können Mails als erledigt oder verworfen markieren.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.inbound_config (
  id int primary key default 1 check (id = 1),
  secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into private.inbound_config (id) values (1) on conflict (id) do nothing;

create table if not exists public.inbound_emails (
  id uuid primary key default gen_random_uuid(),
  resend_id text unique,
  received_at timestamptz not null default now(),
  forwarded_by uuid references auth.users (id) on delete set null,
  forwarded_by_email text not null,
  subject text,
  body text not null,
  attachments jsonb not null default '[]'::jsonb,
  authentication jsonb not null default '{}'::jsonb,
  status text not null default 'neu' check (status in ('neu', 'erledigt', 'verworfen')),
  handled_at timestamptz,
  handled_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists inbound_emails_status_idx on public.inbound_emails (status, received_at desc);

alter table public.inbound_emails enable row level security;
create policy "posteingang lesen" on public.inbound_emails for select to authenticated using (true);
create policy "posteingang bearbeiten" on public.inbound_emails for update to authenticated using (true) with check (true);

create or replace function public.ingest_inbound_email(
  p_secret text,
  p_from text,
  p_subject text,
  p_body text,
  p_received_at timestamptz,
  p_resend_id text,
  p_attachments jsonb,
  p_authentication jsonb
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  if p_secret is null or p_secret <> (select secret from private.inbound_config where id = 1) then
    return 'falsches_geheimnis';
  end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_from)) limit 1;
  if v_user is null then
    return 'unbekannter_absender';
  end if;
  insert into public.inbound_emails
    (resend_id, received_at, forwarded_by, forwarded_by_email, subject, body, attachments, authentication)
  values
    (p_resend_id, coalesce(p_received_at, now()), v_user, lower(trim(p_from)), nullif(p_subject, ''), left(coalesce(p_body, ''), 100000),
     coalesce(p_attachments, '[]'::jsonb), coalesce(p_authentication, '{}'::jsonb))
  on conflict (resend_id) do nothing;
  return 'ok';
end;
$$;

revoke all on function public.ingest_inbound_email(text, text, text, text, timestamptz, text, jsonb, jsonb) from public, authenticated;
grant execute on function public.ingest_inbound_email(text, text, text, text, timestamptz, text, jsonb, jsonb) to anon;

-- Das Geheimnis für Vercel (INBOUND_EMAIL_SECRET) anzeigen:
--   select secret from private.inbound_config;
