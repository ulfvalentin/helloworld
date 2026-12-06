import { supabase } from './supabase'

/**
 * Fundstellen: Wo hat die Suche eine Glutenfrei-Aussage gefunden, und hat ein Admin sie später als richtig oder falsch
 * bewertet? Die Bewertungen lenken spätere Suchen (bewährte Seiten zuerst, abgelehnte Seiten ignorieren).
 */
export interface Finding {
  id: string
  product_id: string | null
  domain: string
  page_url: string
  statement: string
  decision: 'bestaetigt' | 'abgelehnt' | null
  created_at: string
}

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** Fundstelle merken (beim Speichern eines Produkts mit Aussage der Hersteller-Seite). Fehler stoppen nichts. */
export async function recordFinding(f: { product_id: string; page_url: string; statement: string }): Promise<void> {
  if (!supabase) return
  await supabase.from('website_findings').insert({ ...f, domain: host(f.page_url) })
}

/** Admin gibt frei oder lehnt ab: die Fundstellen dieses Produkts bekommen die Bewertung. */
export async function decideFindings(productId: string, decision: 'bestaetigt' | 'abgelehnt'): Promise<void> {
  if (!supabase) return
  const user = (await supabase.auth.getUser()).data.user
  await supabase
    .from('website_findings')
    .update({ decision, decided_by: user?.id ?? null, decided_at: new Date().toISOString() })
    .eq('product_id', productId)
    .is('decision', null)
}

let cache: { at: number; rows: Pick<Finding, 'domain' | 'page_url' | 'decision'>[] } | null = null

async function bewertet() {
  if (cache && Date.now() - cache.at < 5 * 60 * 1000) return cache.rows
  if (!supabase) return []
  const { data, error } = await supabase
    .from('website_findings')
    .select('domain, page_url, decision')
    .not('decision', 'is', null)
    .order('decided_at', { ascending: false })
    .limit(200)
  const rows = error ? [] : ((data ?? []) as NonNullable<typeof cache>['rows'])
  cache = { at: Date.now(), rows }
  return rows
}

/** Bewertete Fundstellen, die zur Marke oder zu den Adressen von der Packung passen (für die Suche). */
export async function findingsFor(q: { brand?: string | null; urls?: string[] }): Promise<{ learned: string[]; avoid: string[] }> {
  const rows = await bewertet().catch(() => [])
  const hosts = new Set((q.urls ?? []).map(host).filter(Boolean))
  const slug = (q.brand ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const fits = (d: string) => [...hosts].some((h) => h === d || h.endsWith(`.${d}`) || d.endsWith(`.${h}`)) || (slug.length >= 4 && d.replace(/[^a-z0-9]/g, '').includes(slug))
  const pick = (decision: Finding['decision']) => [...new Set(rows.filter((r) => r.decision === decision && fits(r.domain)).map((r) => r.page_url))].slice(0, decision === 'bestaetigt' ? 4 : 6)
  return { learned: pick('bestaetigt'), avoid: pick('abgelehnt') }
}

/** Die noch nicht bewertete Fundstelle eines Produkts (für die Karte der Admins). */
export async function undecidedFinding(productId: string): Promise<{ page_url: string; statement: string } | null> {
  if (!supabase) return null
  const { data } = await supabase
    .from('website_findings')
    .select('page_url, statement')
    .eq('product_id', productId)
    .is('decision', null)
    .order('created_at', { ascending: false })
    .limit(1)
  return ((data ?? [])[0] as { page_url: string; statement: string } | undefined) ?? null
}
