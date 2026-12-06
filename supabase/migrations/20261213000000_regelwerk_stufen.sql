-- Regelwerk (REGELWERK.md): vier Stufen, Freigabe nur für 1c/1d, Sortiment-Regeln mit Produktreihe.

-- Stufe 2 „Glutenfrei – bitte erneuern“. (Die alten Werte bleiben im Enum, werden aber nicht mehr benutzt.)
alter type public.gluten_status add value if not exists 'renew_gluten_free';

-- Gespeicherte Einstufungen auf die neuen Stufen umstellen (die App berechnet sie ohnehin bei jedem Laden neu)
update public.products set status = 'unknown' where status = 'unverified_gluten_free';
update public.products set status = 'contains_gluten' where status = 'may_contain_gluten';

-- Freigabe durch einen Admin (nur für 1c/1d: „Sicher glutenfrei“ aus Spurenhinweis ohne Gluten oder Hersteller-Regel)
alter table public.products
  add column if not exists released_at timestamptz,
  add column if not exists released_by uuid references auth.users (id) on delete set null;

-- Bestehende Produkte, die schon als „Sicher glutenfrei“ galten, gelten als freigegeben; alle anderen warten
update public.products set released_at = coalesce(reviewed_at, updated_at) where status = 'verified_gluten_free' and released_at is null;

create or replace function public.product_release_default() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    -- Produkte von Admins gelten sofort als freigegeben, die von Nutzern warten auf die Freigabe
    if public.is_admin() then
      new.released_at := now();
      new.released_by := auth.uid();
    else
      new.released_at := null;
      new.released_by := null;
    end if;
  elsif not public.is_admin() then
    -- nur Admins ändern die Freigabe
    new.released_at := old.released_at;
    new.released_by := old.released_by;
  end if;
  return new;
end;
$$;
drop trigger if exists product_release_default on public.products;
create trigger product_release_default before insert or update on public.products
  for each row execute function public.product_release_default();

-- Sortiment-Regeln: Produktreihe, falls die Aussage nicht für das ganze Sortiment gilt
alter table public.manufacturer_rules
  add column if not exists scope text,
  add column if not exists scope_terms text[];
