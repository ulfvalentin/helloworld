-- Hersteller-Regel „ganzes Sortiment glutenfrei“ (z. B. aus einer Mail der Fuchs-Gruppe).
-- Gilt für alle Produkte des Herstellers (Domain oder Marke), 6 Monate ab dem Datum der Aussage.
alter table public.manufacturer_rules add column if not exists confirmed_at date;
alter table public.manufacturer_rules drop constraint if exists manufacturer_rules_rule_check;
alter table public.manufacturer_rules add constraint manufacturer_rules_rule_check
  check (rule in ('spuren_ausgewiesen', 'sortiment_glutenfrei'));
