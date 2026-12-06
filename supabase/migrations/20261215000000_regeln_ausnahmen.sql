-- Sortiment-Regeln mit Ausnahmen und Mono/Mischung (z. B. Fuchs: Monogewürze außer bestimmte, Mischungen ohne Gluten-Zutaten).
alter table public.manufacturer_rules
  add column if not exists exclude_terms text[],
  add column if not exists ingredient_kind text check (ingredient_kind in ('mono', 'mischung'));
