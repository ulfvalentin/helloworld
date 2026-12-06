-- Regeln aus Herstellermails: Der Hersteller kann für eine Gruppe auch sagen, dass sie NICHT glutenfrei ist
-- (z. B. „rot: mögliche Spuren von Weizen <100 ppm“). verdict: yes = glutenfrei, no = nicht glutenfrei / keine Zusage.
alter table public.manufacturer_rules
  add column if not exists verdict text not null default 'yes' check (verdict in ('yes', 'no'));
