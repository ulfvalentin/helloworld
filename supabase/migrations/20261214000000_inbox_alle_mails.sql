-- Admins sehen alle eingegangenen Mails, auch von Absendern ohne Konto (zum Testen).
-- Nutzer sehen weiter nur ihre eigenen Mails (forwarded_by = auth.uid()); Mails ohne Konto sieht nur ein Admin.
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
  insert into public.inbound_emails
    (resend_id, received_at, forwarded_by, forwarded_by_email, subject, body, attachments, authentication)
  values
    (p_resend_id, coalesce(p_received_at, now()), v_user, lower(trim(p_from)), nullif(p_subject, ''), left(coalesce(p_body, ''), 100000),
     coalesce(p_attachments, '[]'::jsonb), coalesce(p_authentication, '{}'::jsonb))
  on conflict (resend_id) do nothing;
  return case when v_user is null then 'ok_ohne_konto' else 'ok' end;
end;
$$;

revoke all on function public.ingest_inbound_email(text, text, text, text, timestamptz, text, jsonb, jsonb) from public, authenticated;
grant execute on function public.ingest_inbound_email(text, text, text, text, timestamptz, text, jsonb, jsonb) to anon;
