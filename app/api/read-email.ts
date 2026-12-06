// Liest eine Hersteller- oder Händler-Mail mit Gemini aus (POST /api/read-email, nur angemeldete Nutzer).
// Erkennt mehrere Produkte je Mail mit der Aussage zu Gluten. Das Ergebnis ist nur ein Vorschlag: Die App
// zeigt es zur Prüfung an, gespeichert wird erst nach Bestätigung durch den Nutzer.

import { geminiKey, json, verifyUser } from './_auth.js'
import { geminiJson } from './_gemini.js'

export interface EmailProduct {
  name: string
  brand: string
  barcode: string
  article_number?: string
  /** yes: glutenfrei bestätigt · no: nicht glutenfrei / Spuren möglich · unclear: keine eindeutige Aussage */
  verdict: 'yes' | 'no' | 'unclear'
  /** wörtlicher Satz aus der Mail, auf dem die Aussage beruht */
  quote: string
}

/** Eine Regel der Firma: für welche Produkte gilt „glutenfrei“, mit welchen Ausnahmen. */
export interface EmailScope {
  /** kurze Bezeichnung, z. B. „Monogewürze“ */
  label: string
  /** alle: jedes Produkt (der Reihe) · mono: nur Produkte mit einer einzigen Zutat · mischung: nur Mischungen (mehrere Zutaten) */
  /** yes: die Firma sagt, diese Gruppe ist glutenfrei · no: die Firma sagt, sie ist NICHT glutenfrei (Spuren möglich, enthält Gluten, keine Zusage) */
  verdict: 'yes' | 'no'
  kind: 'alle' | 'mono' | 'mischung'
  /** Wörter im Produktnamen, an denen man diese Produkte erkennt; leer = nicht eingeschränkt */
  include_terms: string[]
  /** Produkte (Namen oder Wörter), für die die Firma Glutenfreiheit NICHT zusichert (Ausnahmen) */
  exclude_terms: string[]
  /** Bedingung in Worten, z. B. „nur wenn keine glutenhaltigen Zutaten enthalten sind“; leer, wenn keine genannt */
  condition: string
  quote: string
}

export interface EmailReading {
  manufacturer: string
  contact_name: string
  contact_role: string
  contact_email: string
  phone: string
  website: string
  /** Datum der Hersteller-Antwort als YYYY-MM-DD, sonst leer */
  date: string
  /** Die Aussage gilt für das ganze Sortiment (bzw. alle Produkte einer Marke/Reihe) */
  applies_to_all: boolean
  /** wörtlicher Satz dazu, sonst leer */
  scope_quote: string
  /** Aussagen der Firma für Teile ihres Sortiments (Regeln), sonst leer */
  scopes: EmailScope[]
  products: EmailProduct[]
}

const str = { type: 'string' }
export const SCHEMA = {
  type: 'object',
  properties: {
    manufacturer: { type: 'string', description: 'Firma, die antwortet (Hersteller oder Händler), mit Rechtsform falls genannt' },
    contact_name: { type: 'string', description: 'Name der Person, die für die Firma antwortet (Signatur), nicht der Fragesteller' },
    contact_role: { type: 'string', description: 'Funktion/Abteilung der antwortenden Person' },
    contact_email: { type: 'string', description: 'E-Mail-Adresse der antwortenden Person oder Firma' },
    phone: str,
    website: { type: 'string', description: 'Website der Firma, z. B. www.beispiel.de' },
    date: { type: 'string', description: 'Datum der Antwort der Firma als YYYY-MM-DD; leer, wenn nicht erkennbar' },
    applies_to_all: {
      type: 'boolean',
      description: 'true, wenn die Firma eine Aussage über ihr gesamtes Sortiment oder alle Produkte einer Marke/Reihe macht',
    },
    scope_quote: { type: 'string', description: 'Wörtlicher Satz zur Aussage über das ganze Sortiment oder die Produktreihe; sonst leer' },
    scopes: {
      type: 'array',
      description:
        'Regeln, die die Firma für Teile ihres Sortiments nennt. Eine Regel je Gruppe (z. B. Monogewürze, Gewürzmischungen). Leer, wenn die Firma nur einzelne Produkte nennt oder keine Gruppe.',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string', description: 'kurze Bezeichnung der Gruppe, z. B. "Monogewürze"' },
          verdict: { type: 'string', enum: ['yes', 'no'], description: 'yes: die Firma sagt, diese Gruppe ist glutenfrei. no: die Firma sagt, sie ist NICHT glutenfrei (z. B. Spuren von Gluten möglich, enthält Gluten, keine Zusage)' },
          kind: { type: 'string', enum: ['alle', 'mono', 'mischung'], description: 'mono: nur Produkte mit einer einzigen Zutat; mischung: nur Mischungen; alle: jedes Produkt der Gruppe' },
          include_terms: { type: 'array', items: { type: 'string' }, description: 'Wörter im Produktnamen, an denen man Produkte der Gruppe erkennt; leer, wenn die Gruppe nicht über Namen einzugrenzen ist' },
          exclude_terms: { type: 'array', items: { type: 'string' }, description: 'Ausnahmen: Produkte oder Namensteile, für die die Firma Glutenfreiheit NICHT zusichert (so genau wie in der Mail)' },
          condition: { type: 'string', description: 'Bedingung der Firma in Worten, z. B. "nur wenn keine glutenhaltigen Zutaten enthalten sind"; leer, wenn keine genannt' },
          quote: { type: 'string', description: 'Wörtlicher Satz der Firma zu dieser Gruppe' },
        },
        required: ['label', 'verdict', 'kind', 'include_terms', 'exclude_terms', 'condition', 'quote'],
      },
    },
    products: {
      type: 'array',
      description: 'Jedes Produkt, zu dem die Firma eine Aussage über Gluten macht. Leer, wenn keine Produkte genannt sind.',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Produktname ohne Marke, so genau wie in der Mail' },
          brand: { type: 'string', description: 'Marke des Produkts' },
          barcode: { type: 'string', description: 'EAN/GTIN, nur Ziffern; leer, wenn nicht genannt' },
          article_number: { type: 'string', description: 'Artikel-/Produktnummer des Händlers oder Herstellers; leer, wenn nicht genannt' },
          verdict: { type: 'string', enum: ['yes', 'no', 'unclear'] },
          quote: { type: 'string', description: 'Wörtlicher Satz aus der Mail, auf dem die Einstufung beruht' },
        },
        required: ['name', 'brand', 'barcode', 'verdict', 'quote'],
      },
    },
  },
  required: ['manufacturer', 'contact_name', 'contact_role', 'contact_email', 'phone', 'website', 'date', 'applies_to_all', 'scope_quote', 'scopes', 'products'],
}

const SYSTEM = `Du liest E-Mails, in denen Hersteller oder Händler Fragen zu Gluten in ihren Lebensmitteln beantworten.
Die Mail ist oft weitergeleitet: Maßgeblich ist die Antwort der Firma, nicht die Frage oder die Weiterleitung.
Für jedes Produkt, über das die Firma etwas zu Gluten sagt:
- verdict "yes" nur, wenn die Firma klar bestätigt, dass das Produkt glutenfrei ist (auch ohne Spuren-Risiko).
- verdict "no", wenn das Produkt Gluten enthält, Spuren/Kreuzkontamination möglich sind oder die Firma Glutenfreiheit nicht zusichert.
- verdict "unclear", wenn die Aussage ausweicht oder fehlt.
Gilt eine Aussage für eine ganze Produktreihe mit einzeln genannten Sorten, nimm jede Sorte als eigenes Produkt.
Sagt die Firma etwas über ihr ganzes Sortiment (z. B. „alle unsere Produkte sind glutenfrei“), setze applies_to_all und
zitiere den Satz in scope_quote; einzeln genannte Produkte trotzdem in products aufführen.
applies_to_all setzen, wenn die Firma für das ganze Sortiment oder für ganze Produktgruppen ausdrücklich Glutenfreiheit zusichert.
Verwandle die Aussagen der Firma in Regeln (scopes), eine je Produktgruppe. Beispiel: „Alle Monogewürze sind glutenfrei, außer X und Y;
Gewürzmischungen sind glutenfrei, wenn sie keine glutenhaltigen Zutaten enthalten“ ergibt zwei Regeln: Monogewürze (kind mono, exclude_terms X, Y)
und Gewürzmischungen (kind mischung). Ausnahmen gehören in exclude_terms der Regel, nicht in eine eigene Regel. Jede Regel hat ein verdict: yes, wenn die Firma die Gruppe als glutenfrei bezeichnet, no, wenn sie sagt, dass Spuren von Gluten möglich sind,
die Gruppe Gluten enthält oder keine Zusage gemacht wird (z. B. eine Farbkategorie „rot: mögliche Spuren von Weizen <100 ppm“). Nimm auch
Gruppen mit verdict no auf: Sie sind genauso wichtig wie die glutenfreien.
Gehe die Mail vor der Antwort Satz für Satz durch: Jede Aussage über eine andere Produktgruppe oder mit einer anderen Bedingung
(z. B. Monogewürze, Gewürzmischungen, Kräuter, Salze, Zubereitungen, Bio-Linie) ist eine eigene Regel. Lass keine Gruppe weg, auch wenn sie
nur in einem Nebensatz steht. Sagt die Firma, dass NICHT alles glutenfrei ist, sondern nur
unter Bedingungen, gib genau diese Gruppen und Bedingungen als scopes zurück (auch wenn kein einzelnes Produkt genannt wird). Nennt sie nur
einzelne Produkte (etwa mit Barcode oder Artikelnummer) als glutenfrei, ist applies_to_all false, und alle anderen
Produkte sind NICHT bestätigt. Barcode (EAN) und Artikelnummer genau so übernehmen, wie sie in der Mail stehen.
Erfinde nichts: Felder, die nicht in der Mail stehen, bleiben leer. Zitate wörtlich übernehmen.`

const MAX_TEXT = 40000

export function isValidEmailReading(v: unknown): v is EmailReading {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  if (!Array.isArray(r.products)) return false
  return r.products.every(
    (p) =>
      p && typeof p === 'object' && typeof (p as EmailProduct).name === 'string' && ['yes', 'no', 'unclear'].includes((p as EmailProduct).verdict),
  )
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return json({ ok: false, error: 'POST erwartet' }, 405)
    const apiKey = geminiKey()
    if (!apiKey) return json({ ok: false, configured: false, error: 'Keine KI eingerichtet (Gemini-Schlüssel fehlt)' }, 503)
    if ((await verifyUser(request)) === false) return json({ ok: false, error: 'Nicht angemeldet' }, 401)

    const body = (await request.json().catch(() => null)) as { text?: unknown } | null
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, MAX_TEXT) : ''
    if (!text) return json({ ok: false, error: 'Leere E-Mail' }, 400)

    const r = await geminiJson({
      apiKey,
      system: SYSTEM,
      parts: [{ text: `E-Mail:\n\n${text}` }],
      schema: SCHEMA,
      isValid: isValidEmailReading,
      timeoutMs: 30000,
    })
    return r.ok ? json({ ok: true, reading: r.value, model: r.model }) : json({ ok: false, error: r.error }, r.status)
  },
}
