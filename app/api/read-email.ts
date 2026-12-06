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
  /** Stichwörter der Produktreihe, falls die Aussage nur für einen Teil des Sortiments gilt; sonst leer */
  scope_terms: string[]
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
    scope_terms: {
      type: 'array',
      items: { type: 'string' },
      description: 'Gilt die Aussage nur für eine Produktreihe oder einen Teil des Sortiments: Wörter, die in den Produktnamen dieser Reihe vorkommen (z. B. "Bio", "Gewürzmischungen"). Leer, wenn die Aussage das ganze Sortiment betrifft.',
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
  required: ['manufacturer', 'contact_name', 'contact_role', 'contact_email', 'phone', 'website', 'date', 'applies_to_all', 'scope_quote', 'scope_terms', 'products'],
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
applies_to_all setzen, wenn die Firma für das ganze Sortiment oder für eine ganze Produktreihe ausdrücklich Glutenfreiheit zusichert.
Gilt die Zusage nur für eine Produktreihe (nicht für alles), nenne in scope_terms die Wörter, an denen man Produkte dieser Reihe im Namen erkennt. Nennt sie nur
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
