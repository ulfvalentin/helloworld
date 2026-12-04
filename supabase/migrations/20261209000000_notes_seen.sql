-- Anmerkungen: wann ein Admin sie zum ersten Mal gesehen hat (danach verschwinden die Hinweise in der App;
-- die Anmerkung bleibt am Produkt sichtbar, bis ein Admin sie auf „erledigt“ setzt)
alter table public.product_notes add column if not exists seen_at timestamptz;
