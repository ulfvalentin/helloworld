import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'
import { hostOf } from './contact'

/** Hersteller-Regel (Tabelle `manufacturer_rules`), z. B. „Spuren werden immer ausgewiesen“. */
export interface ManufacturerRule {
  id: string
  manufacturer: string
  domain: string | null
  rule: 'spuren_ausgewiesen' | 'sortiment_glutenfrei'
  quote: string | null
  source_url: string | null
  /** Datum der Herstelleraussage (bei `sortiment_glutenfrei`: Beginn der 6 Monate Gültigkeit) */
  confirmed_at: string | null
  /** nur bei `sortiment_glutenfrei`: Produktreihe, für die die Aussage gilt (leer = ganzes Sortiment) */
  scope: string | null
  /** Stichwörter im Produktnamen, die zur Produktreihe gehören; leer = ganzes Sortiment */
  scope_terms: string[] | null
}

/** Gleiche Liste wie in app_admins (Migration 20261206000000) */
const ADMIN_EMAILS = ['an.feevalentin@gmail.com', 'uvalentin@proton.me']

let cache: ManufacturerRule[] = []
let version = 0
const listeners = new Set<() => void>()

/** Regeln laden (beim Start und nach Änderungen). Fehlt die Tabelle noch, bleibt die Liste leer. */
export async function loadRules(): Promise<ManufacturerRule[]> {
  if (!supabase) return cache
  const { data, error } = await supabase.from('manufacturer_rules').select('id, manufacturer, domain, rule, quote, source_url, confirmed_at, scope, scope_terms')
  if (!error) {
    cache = (data ?? []) as ManufacturerRule[]
    version++
    listeners.forEach((l) => l())
  }
  return cache
}

export function onRulesChange(l: () => void): () => void {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

const norm = (s: string | null | undefined) =>
  (s ?? '')
    .toLowerCase()
    .replace(/\b(gmbh|co|kg|ag|se|ohg|mbh|ug|e\.?\s?k|&)\b/g, ' ')
    .replace(/[^a-z0-9äöüß]+/g, ' ')
    .trim()

type RuleTarget = { name?: string | null; brand?: string | null; contact_domain?: string | null; source_url?: string | null }

function matches(r: ManufacturerRule, p: RuleTarget): boolean {
  const domain = p.contact_domain ?? hostOf(p.source_url)
  const brand = norm(p.brand)
  const maker = Boolean(
    (r.domain && domain && (domain === r.domain || domain.endsWith(`.${r.domain}`))) || (brand && norm(r.manufacturer) && brand.startsWith(norm(r.manufacturer))),
  )
  if (!maker) return false
  // Gilt die Aussage nur für eine Produktreihe, muss der Produktname (bei jedem Scan neu geprüft) dazu passen
  const terms = (r.scope_terms ?? []).map(norm).filter(Boolean)
  if (terms.length === 0) return true
  const hay = norm(`${p.name ?? ''} ${p.brand ?? ''}`)
  return terms.some((t) => hay.includes(t))
}

/** Regel „Spuren werden immer ausgewiesen“ für ein Produkt: gleiche Domain oder Marke/Hersteller beginnt mit dem Regel-Namen. */
export function ruleFor(p: RuleTarget): ManufacturerRule | null {
  return cache.find((r) => r.rule === 'spuren_ausgewiesen' && matches(r, p)) ?? null
}

/** Aussage des Herstellers für sein ganzes Sortiment („alle Produkte glutenfrei“), neueste zuerst. */
export function rangeRuleFor(p: RuleTarget): ManufacturerRule | null {
  return (
    cache
      .filter((r) => r.rule === 'sortiment_glutenfrei' && r.confirmed_at && matches(r, p))
      .sort((a, b) => (b.confirmed_at ?? '').localeCompare(a.confirmed_at ?? ''))[0] ?? null
  )
}

/** Beide Regeln als Eingabe für die Einstufung. */
export function rulesFor(p: RuleTarget) {
  const range = rangeRuleFor(p)
  return {
    manufacturerRule: ruleFor(p),
    manufacturerRange: range ? { manufacturer: range.manufacturer, quote: range.quote, confirmed_at: range.confirmed_at!, scope: range.scope } : null,
  }
}

export async function addRule(
  rule: Omit<ManufacturerRule, 'id' | 'rule' | 'confirmed_at' | 'scope' | 'scope_terms'> & {
    rule?: ManufacturerRule['rule']
    confirmed_at?: string | null
    scope?: string | null
    scope_terms?: string[] | null
  },
): Promise<void> {
  if (!supabase) throw new Error('Ohne Datenbank nicht möglich')
  const { error } = await supabase.from('manufacturer_rules').insert({ ...rule, rule: rule.rule ?? 'spuren_ausgewiesen' })
  if (error) throw new Error(error.message)
  await loadRules()
}

export async function deleteRule(id: string): Promise<void> {
  if (!supabase) return
  const { error } = await supabase.from('manufacturer_rules').delete().eq('id', id)
  if (error) throw new Error(error.message)
  await loadRules()
}

/** Ist der angemeldete Nutzer Admin? (Datenbankfunktion is_admin; ohne Datenbank: ja, Demo) */
export async function checkAdmin(): Promise<boolean> {
  // Demo ohne Datenbank: Admin; zum Ausprobieren der Nutzer-Ansicht localStorage 'ws-demo-role' = 'user'
  if (!supabase) {
    try {
      return localStorage.getItem('ws-demo-role') !== 'user'
    } catch {
      return true
    }
  }
  const { data, error } = await supabase.rpc('is_admin')
  if (!error) return data === true
  // Datenbank noch ohne is_admin (Migration 20261206000000 fehlt): zur Anzeige an der Login-Adresse erkennen.
  // Die Rechte selbst prüft immer die Datenbank.
  const email = (await supabase.auth.getUser()).data.user?.email?.toLowerCase() ?? ''
  return ADMIN_EMAILS.includes(email)
}

/** Zählt Änderungen an den Regeln – als Abhängigkeit für neu zu berechnende Einstufungen. */
export function useRulesVersion(): number {
  return useSyncExternalStore(onRulesChange, () => version)
}
