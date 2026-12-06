import { findingsFor } from './findings'
export interface ManufacturerResult {
  found: boolean
  sourceUrl: string | null
  title: string | null
  ingredients: string | null
  glutenStatements: string[]
  /** Seite, auf der die Glutenfrei-Aussage steht */
  statementUrl?: string | null
  /** alle gefundenen Aussagen mit der Seite, auf der sie stehen */
  statementSources?: { statement: string; url: string }[]
  allergens: string | null
  /** Produktfoto von der Hersteller-Seite (https) */
  imageUrl?: string | null
  /** Zweite passende Seite mit Zutaten (zum Vergleich) */
  alternative?: { url: string; title: string | null; ingredients: string } | null
  /** `haendler`: Hersteller-Seite ohne Zutaten, Angaben von einer Händlerseite */
  source?: 'hersteller' | 'haendler'
  /** false: Zutaten eines sehr ähnlichen Produkts */
  exact: boolean
  message: string
}

export interface ManufacturerQuery {
  name?: string | null
  brand?: string | null
  barcode?: string | null
  urls?: string[]
  hints?: string[]
  /** Seiten mit früher bestätigten Aussagen / abgelehnten Aussagen (aus `website_findings`) */
  learned?: string[]
  avoid?: string[]
}

/**
 * Fragt die Server-Funktion /api/product-info, die die Hersteller-Website besucht.
 * `null`, wenn die Funktion nicht erreichbar ist (z. B. lokal ohne Vercel).
 */
export async function lookupManufacturer(input: ManufacturerQuery): Promise<ManufacturerResult | null> {
  // Was Admins früher als richtig oder falsch bewertet haben, lenkt die Suche
  const learnt = await findingsFor(input).catch(() => ({ learned: [], avoid: [] }))
  const q = { ...input, learned: input.learned ?? learnt.learned, avoid: input.avoid ?? learnt.avoid }
  const params = new URLSearchParams()
  if (q.name) params.set('name', q.name)
  if (q.brand) params.set('brand', q.brand)
  if (q.barcode) params.set('barcode', q.barcode)
  for (const u of q.urls ?? []) params.append('url', u)
  for (const h of q.hints ?? []) params.append('hint', h)
  for (const u of q.learned ?? []) params.append('learned', u)
  for (const u of q.avoid ?? []) params.append('avoid', u)
  try {
    const res = await fetch(`/api/product-info?${params}`, { signal: AbortSignal.timeout(40000) })
    if (!res.ok || !/json/.test(res.headers.get('content-type') ?? '')) return null
    return (await res.json()) as ManufacturerResult
  } catch {
    return null
  }
}
