import { contactDomain } from '../../lib/contact'
import { supabase } from '../../lib/supabase'
import { type ParsedEmail, parseEmail, readableEmail } from './parseEmail'

export type Verdict = 'yes' | 'no' | 'unclear'

/** Ein Produkt aus der Mail, wie es zur Prüfung vorgeschlagen wird. */
export interface MailProduct {
  name: string
  brand: string
  barcode: string
  verdict: Verdict
  quote: string | null
}

/** Eine Regel des Herstellers für einen Teil seines Sortiments, wie sie aus der Mail gelesen wurde. */
export interface MailScope {
  label: string
  /** yes: Hersteller sagt glutenfrei · no: Hersteller sagt nicht glutenfrei / Spuren möglich */
  verdict: 'yes' | 'no'
  kind: 'alle' | 'mono' | 'mischung'
  includeTerms: string[]
  excludeTerms: string[]
  /** Bedingung des Herstellers in Worten (nur zur Anzeige) */
  condition: string
  quote: string | null
}

/** Was aus der Mail erkannt wurde: gemeinsame Angaben und ein oder mehrere Produkte. */
export interface EmailAnalysis {
  parsed: ParsedEmail
  manufacturer: string
  contactName: string
  contactEmail: string
  /** Funktion, Telefon, Website */
  contactExtra: string
  website: string | null
  /** Domain des Herstellers/Händlers (aus Absender-Adresse oder Website) */
  domain: string | null
  /** Aussage über das ganze Sortiment, falls die Mail eine macht (wörtlich) */
  wholeRange: string | null
  /** Regeln des Herstellers für Teile des Sortiments (leer: nur die Aussage `wholeRange` für alles) */
  scopes: MailScope[]
  /** YYYY-MM-DD oder null */
  date: string | null
  products: MailProduct[]
  /** ki: von der KI gelesen · regeln: ohne KI (nur ein Produkt erkennbar) */
  source: 'ki' | 'regeln'
  /** Warum die KI nicht geholfen hat (nur zur Anzeige) */
  aiError?: string
}

/** Antwort von `/api/read-email` (siehe api/read-email.ts). */
export interface AiReading {
  manufacturer: string
  contact_name: string
  contact_role: string
  contact_email: string
  phone: string
  website: string
  date: string
  applies_to_all?: boolean
  scope_quote?: string
  scopes?: { label: string; verdict?: 'yes' | 'no'; kind: 'alle' | 'mono' | 'mischung'; include_terms: string[]; exclude_terms: string[]; condition?: string; quote: string }[]
  products: { name: string; brand: string; barcode: string; article_number?: string; verdict: Verdict; quote: string }[]
}

export interface AnalyzeDeps {
  readWithAi(text: string): Promise<{ reading: AiReading | null; error?: string }>
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
const validDate = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null)
const digits = (s: string | null | undefined) => {
  const d = (s ?? '').replace(/\D/g, '')
  return d.length === 8 || d.length === 12 || d.length === 13 || d.length === 14 ? d : ''
}

/** Führt KI-Ergebnis und eigene Auswertung zusammen: KI zuerst, die Regeln füllen Lücken. */
export function mergeAnalysis(parsed: ParsedEmail, ai: AiReading | null, aiError?: string): EmailAnalysis {
  const manufacturer = clean(ai?.manufacturer) || clean(parsed.manufacturer)
  const website = clean(ai?.website) || parsed.website
  const role = clean(ai?.contact_role) || clean(parsed.contactRole)
  const phone = clean(ai?.phone) || clean(parsed.phone)
  const aiProducts = (ai?.products ?? [])
    .map((p) => ({
      name: clean(p.name),
      brand: clean(p.brand) || manufacturer,
      barcode: digits(p.barcode),
      verdict: p.verdict,
      quote: [clean(p.quote), clean(p.article_number) && `(Artikelnummer ${clean(p.article_number)})`].filter(Boolean).join(' ') || null,
    }))
    .filter((p) => p.name || p.barcode)
  const fallback: MailProduct[] =
    parsed.product || parsed.barcode
      ? [{ name: clean(parsed.product), brand: manufacturer, barcode: parsed.barcode ?? '', verdict: parsed.verdict, quote: parsed.quote }]
      : []
  // Regeln des Herstellers für Gruppen seines Sortiments – auch wenn er nur Bedingungen nennt („nicht alles ist glutenfrei“)
  const scopes: MailScope[] = (ai?.scopes ?? [])
    .map((s) => ({
      label: clean(s.label) || 'Sortiment',
      verdict: s.verdict === 'no' ? ('no' as const) : ('yes' as const),
      kind: s.kind === 'mono' || s.kind === 'mischung' ? s.kind : ('alle' as const),
      includeTerms: (s.include_terms ?? []).map(clean).filter(Boolean),
      excludeTerms: (s.exclude_terms ?? []).map(clean).filter(Boolean),
      condition: clean(s.condition),
      quote: clean(s.quote) || null,
    }))
    .filter((s) => s.quote || s.includeTerms.length || s.excludeTerms.length || s.condition)
  const contactEmail = clean(ai?.contact_email) || clean(parsed.contactEmail ?? parsed.fromEmail)
  return {
    parsed,
    manufacturer,
    contactName: clean(ai?.contact_name) || clean(parsed.contactName ?? parsed.fromName),
    contactEmail,
    domain: contactDomain(contactEmail, website) ?? contactDomain(parsed.fromEmail, null),
    scopes: scopes,
    wholeRange: ai?.applies_to_all
      ? clean(ai.scope_quote) || 'Die Aussage gilt für das gesamte Sortiment.'
      : scopes.length
        ? [...new Set(scopes.map((s) => s.quote).filter(Boolean))].join(' ')
        : null,
    contactExtra: [role, phone && `Tel. ${phone}`, website].filter(Boolean).join(' · '),
    website: website || null,
    date: validDate(ai?.date) ?? parsed.date,
    // Nennt die Mail nur Regeln (Gruppen, Bedingungen), ist die Produktsuche im Text nicht gemeint
    products: aiProducts.length ? aiProducts : scopes.length ? [] : fallback,
    source: aiProducts.length ? 'ki' : 'regeln',
    aiError: aiProducts.length || scopes.length ? undefined : (aiError ?? (ai ? 'Die KI hat in der Mail keine Produkte gefunden.' : undefined)),
  }
}

const defaultDeps: AnalyzeDeps = {
  async readWithAi(text) {
    const token = supabase ? ((await supabase.auth.getSession()).data.session?.access_token ?? null) : null
    if (!token) return { reading: null, error: 'Nicht angemeldet' }
    const res = await fetch('/api/read-email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(60000),
    }).catch(() => null)
    if (!res) return { reading: null, error: 'Die KI hat nicht rechtzeitig geantwortet.' }
    const body = (await res.json().catch(() => null)) as { ok?: boolean; reading?: AiReading; error?: string } | null
    return res.ok && body?.reading ? { reading: body.reading } : { reading: null, error: body?.error ?? `Fehler ${res.status}` }
  },
}

/** Liest die Mail: erst eigene Regeln (Kopfzeilen, Weiterleitung, Signatur), dann die KI für alle Produkte. */
export async function analyzeEmail(raw: string, deps: AnalyzeDeps = defaultDeps): Promise<EmailAnalysis> {
  const parsed = parseEmail(raw)
  const ai = await deps.readWithAi(readableEmail(raw)).catch((e: unknown) => ({ reading: null, error: String(e) }))
  return mergeAnalysis(parsed, ai.reading, ai.error)
}
