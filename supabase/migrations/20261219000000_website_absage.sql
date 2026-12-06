-- Aussagen von Hersteller-Websites können auch eine Absage sein („Gluten kann nicht garantiert werden“). Nutzer dürfen sie wie die
-- positive Aussage als Bestätigung (mit confirms_gluten_free = false) anlegen; sie gilt sofort (Vorsicht geht vor).
drop policy if exists "bestätigung aus website-fund anlegen" on public.manufacturer_confirmations;
create policy "bestätigung aus website-fund anlegen" on public.manufacturer_confirmations for insert to authenticated
  with check (contact = 'Hersteller-Website');
