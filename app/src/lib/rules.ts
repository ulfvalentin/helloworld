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
  /** Ausnahmen: Produkte (Namensteile), für die die Aussage ausdrücklich nicht gilt */
  exclude_terms: string[] | null
  /** `mono`: nur Produkte mit einer Zutat · `mischung`: nur Mischungen · leer: beides */
  ingredient_kind: 'mono' | 'mischung' | null
  /** `yes`: Hersteller sagt glutenfrei · `no`: Hersteller sagt nicht glutenfrei / Spuren möglich (fehlt in alter Datenbank: yes) */
  verdict?: 'yes' | 'no' | null
}

/** Gleiche Liste wie in app_admins (Migration 20261206000000) */
const ADMIN_EMAILS = ['an.feevalentin@gmail.com', 'uvalentin@proton.me']

let cache: ManufacturerRule[] = []
let version = 0
const listeners = new Set<() => void>()

/** Regeln laden (beim Start und nach Änderungen). Fehlt die Tabelle noch, bleibt die Liste leer. */
export async function loadRules(): Promise<ManufacturerRule[]> {
  if (!supabase) return cache
  // Fehlen neuere Spalten (Migrationen noch nicht ausgeführt), mit weniger Spalten laden statt die Regeln zu verlieren
  const sets = [
    'id, manufacturer, domain, rule, quote, source_url, confirmed_at, scope, scope_terms, exclude_terms, ingredient_kind, verdict',
    'id, manufacturer, domain, rule, quote, source_url, confirmed_at, scope, scope_terms, exclude_terms, ingredient_kind',
    'id, manufacturer, domain, rule, quote, source_url, confirmed_at, scope, scope_terms',
    'id, manufacturer, domain, rule, quote, source_url',
  ]
  for (const cols of sets) {
    const { data, error } = await supabase.from('manufacturer_rules').select(cols)
    if (error) continue
    cache = ((data ?? []) as unknown as Partial<ManufacturerRule>[]).map((r) => ({ ...({ confirmed_at: null, scope: null, scope_terms: null, exclude_terms: null, ingredient_kind: null, verdict: 'yes' } as Partial<ManufacturerRule>), ...r }) as ManufacturerRule)
    version++
    listeners.forEach((l) => l())
    break
  }
  return cache
}

/** Regeln direkt setzen (für Tests). */
export function setRules(list: ManufacturerRule[]): void {
  cache = list
  version++
  listeners.forEach((l) => l())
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

type RuleTarget = { name?: string | null; ingredients_text?: string | null; brand?: string | null; contact_domain?: string | null; source_url?: string | null }

/** Anzahl der Zutaten einer Zutatenliste („Zutaten: Pfeffer“ → 1, „Salz, Pfeffer (schwarz, gemahlen)“ → 2). */
export function ingredientCount(text: string | null | undefined): number {
  const t = (text ?? '').replace(/^\s*zutaten\s*:?/i, '')
  let depth = 0
  let current = ''
  const parts: string[] = []
  for (const ch of t) {
    if (ch === '(' || ch === '[') depth++
    if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1)
    if ((ch === ',' || ch === ';') && depth === 0) {
      parts.push(current)
      current = ''
    } else current += ch
  }
  parts.push(current)
  return parts.map((x) => x.replace(/[.\s]+$/, '').trim()).filter(Boolean).length
}

/**
 * Gehört das Produkt zu diesem Hersteller? Gleiche Domain (auch Unterdomain), oder Marke und Herstellername beginnen gleich
 * (in beide Richtungen: „Fuchs“ passt zu „Fuchs Gruppe“), oder das erste Wort stimmt überein (ab 4 Zeichen).
 */
export function isMakerProduct(maker: { manufacturer: string; domain?: string | null }, p: RuleTarget): boolean {
  const domain = p.contact_domain ?? hostOf(p.source_url)
  if (maker.domain && domain && (domain === maker.domain || domain.endsWith(`.${maker.domain}`))) return true
  const b = norm(p.brand)
  const m = norm(maker.manufacturer)
  if (!b || !m) return false
  if (b.startsWith(m) || (b.length >= 4 && m.startsWith(b))) return true
  const fb = b.split(' ')[0]
  return fb.length >= 4 && fb === m.split(' ')[0]
}

function makerMatches(r: ManufacturerRule, p: RuleTarget): boolean {
  return isMakerProduct(r, p)
}

const hay = (p: RuleTarget) => norm(`${p.name ?? ''} ${p.brand ?? ''}`)
const hits = (terms: string[] | null | undefined, text: string) => (terms ?? []).map(norm).filter(Boolean).find((t) => text.includes(t)) ?? null

/** Passt das Produkt zur Gruppe der Regel (Namens-Stichwörter, Mono/Mischung)? Wird bei jedem Scan neu geprüft. */
function scopeMatches(r: ManufacturerRule, p: RuleTarget): boolean {
  const terms = (r.scope_terms ?? []).map(norm).filter(Boolean)
  if (terms.length && !terms.some((t) => hay(p).includes(t))) return false
  if (r.ingredient_kind) {
    const n = ingredientCount(p.ingredients_text)
    if (n === 0) return false // ohne Zutatenliste lässt sich nicht sagen, ob Mono oder Mischung
    if (r.ingredient_kind === 'mono' ? n !== 1 : n < 2) return false
  }
  return true
}

/** Regel „Spuren werden immer ausgewiesen“ für ein Produkt: gleiche Domain oder Marke/Hersteller beginnt mit dem Regel-Namen. */
export function ruleFor(p: RuleTarget): ManufacturerRule | null {
  return cache.find((r) => r.rule === 'spuren_ausgewiesen' && makerMatches(r, p)) ?? null
}

const rangeRules = (p: RuleTarget) => cache.filter((r) => r.rule === 'sortiment_glutenfrei' && r.confirmed_at && makerMatches(r, p))
const isNo = (r: ManufacturerRule) => r.verdict === 'no'

/**
 * Keine Zusage laut Hersteller: Entweder steht das Produkt auf der Ausnahmeliste einer Regel „glutenfrei“, oder es gehört zu einer
 * Gruppe, für die der Hersteller ausdrücklich sagt, dass sie NICHT glutenfrei ist (z. B. „Spuren möglich“).
 */
export function rangeExclusionFor(p: RuleTarget): { manufacturer: string; term: string; quote: string | null; group?: boolean } | null {
  for (const r of rangeRules(p)) {
    if (isNo(r)) {
      if (scopeMatches(r, p)) return { manufacturer: r.manufacturer, term: r.scope ?? 'Sortiment', quote: r.quote, group: true }
    } else {
      const term = hits(r.exclude_terms, hay(p))
      if (term) return { manufacturer: r.manufacturer, term, quote: r.quote }
    }
  }
  return null
}

/** Aussage „glutenfrei“ des Herstellers für sein Sortiment oder eine Produktgruppe, die auf dieses Produkt passt (neueste zuerst). */
export function rangeRuleFor(p: RuleTarget): ManufacturerRule | null {
  if (rangeExclusionFor(p)) return null
  return (
    rangeRules(p)
      .filter((r) => !isNo(r))
      .sort((a, b) => (b.confirmed_at ?? '').localeCompare(a.confirmed_at ?? ''))
      .find((r) => scopeMatches(r, p)) ?? null
  )
}

/** Für Admins: Welche Sortiment-Regeln des Herstellers gelten für das Produkt, und warum (nicht)? */
export function ruleDiagnostics(p: RuleTarget): { label: string; verdict: 'yes' | 'no'; applies: boolean; why: string }[] {
  return rangeRules(p).map((r) => {
    const label = r.scope ?? 'Ganzes Sortiment'
    const verdict = isNo(r) ? ('no' as const) : ('yes' as const)
    const excluded = verdict === 'yes' ? hits(r.exclude_terms, hay(p)) : null
    if (excluded) return { label, verdict, applies: false, why: `Das Produkt steht auf der Ausnahmeliste („${excluded}“).` }
    const terms = (r.scope_terms ?? []).map(norm).filter(Boolean)
    if (terms.length && !terms.some((t) => hay(p).includes(t))) return { label, verdict, applies: false, why: `Der Produktname enthält keines der Wörter (${(r.scope_terms ?? []).join(', ')}).` }
    if (r.ingredient_kind) {
      const n = ingredientCount(p.ingredients_text)
      if (n === 0) return { label, verdict, applies: false, why: 'Es gibt keine Zutatenliste – ob Mono oder Mischung, lässt sich nicht bestimmen.' }
      if (r.ingredient_kind === 'mono' ? n !== 1 : n < 2)
        return { label, verdict, applies: false, why: `Das Produkt hat ${n} ${n === 1 ? 'Zutat' : 'Zutaten'}, die Regel gilt nur für ${r.ingredient_kind === 'mono' ? 'Produkte mit einer Zutat' : 'Mischungen'}.` }
    }
    return { label, verdict, applies: true, why: verdict === 'yes' ? 'Die Regel gilt (nur ohne glutenhaltige Zutat).' : 'Die Regel gilt: keine Zusage des Herstellers.' }
  })
}

/** Beide Regeln (und eine Ausnahme) als Eingabe für die Einstufung. */
export function rulesFor(p: RuleTarget) {
  const range = rangeRuleFor(p)
  return {
    manufacturerRule: ruleFor(p),
    sourceUrl: p.source_url ?? null,
    manufacturerRange: range ? { manufacturer: range.manufacturer, quote: range.quote, confirmed_at: range.confirmed_at!, scope: range.scope, source_url: range.source_url } : null,
    manufacturerExclusion: rangeExclusionFor(p),
  }
}

export async function addRule(
  rule: Omit<ManufacturerRule, 'id' | 'rule' | 'confirmed_at' | 'scope' | 'scope_terms' | 'exclude_terms' | 'ingredient_kind' | 'verdict'> & {
    rule?: ManufacturerRule['rule']
    confirmed_at?: string | null
    scope?: string | null
    scope_terms?: string[] | null
    exclude_terms?: string[] | null
    ingredient_kind?: 'mono' | 'mischung' | null
    verdict?: 'yes' | 'no'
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
