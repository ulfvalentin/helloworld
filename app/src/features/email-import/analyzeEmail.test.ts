import { describe, expect, it } from 'vitest'
import { analyzeEmail, type AiReading, mergeAnalysis } from './analyzeEmail'
import { parseEmail } from './parseEmail'
import { authWarning, inboxRaw } from './inbox'

const MAIL = `Von: Kundenservice <service@kaese-beispiel.de>
Gesendet: Montag, 12. Oktober 2026 10:00
Betreff: AW: Anfrage zu Bergkäse

Sehr geehrter Herr Muster,
unser Bergkäse ist glutenfrei.

Mit freundlichen Grüßen
Anna Beispiel
Qualitätssicherung
Käserei Beispiel GmbH`

const AI: AiReading = {
  manufacturer: 'Käserei Beispiel GmbH',
  contact_name: 'Anna Beispiel',
  contact_role: 'Qualitätssicherung',
  contact_email: '',
  phone: '',
  website: '',
  date: '2026-10-12',
  products: [
    { name: 'Bergkäse', brand: '', barcode: '4001234567890', verdict: 'yes', quote: 'unser Bergkäse ist glutenfrei.' },
    { name: 'Rahmkäse mit Kräutern', brand: 'Beispiel', barcode: '123', verdict: 'no', quote: 'kann Spuren von Weizen enthalten' },
  ],
}

describe('mergeAnalysis', () => {
  it('übernimmt alle Produkte der KI und ergänzt die Marke', () => {
    const a = mergeAnalysis(parseEmail(MAIL), AI)
    expect(a.source).toBe('ki')
    expect(a.products).toHaveLength(2)
    expect(a.products[0]).toMatchObject({ name: 'Bergkäse', brand: 'Käserei Beispiel GmbH', barcode: '4001234567890', verdict: 'yes' })
    // ungültige Barcodes werden verworfen
    expect(a.products[1]).toMatchObject({ brand: 'Beispiel', barcode: '', verdict: 'no' })
    expect(a.date).toBe('2026-10-12')
    expect(a.contactEmail).toBe('service@kaese-beispiel.de')
    expect(a.contactExtra).toBe('Qualitätssicherung')
  })
  it('fällt ohne KI auf die eigenen Regeln zurück (ein Produkt)', () => {
    const a = mergeAnalysis(parseEmail(MAIL), null, 'Keine KI eingerichtet')
    expect(a.source).toBe('regeln')
    expect(a.aiError).toBe('Keine KI eingerichtet')
    expect(a.products).toHaveLength(1)
    expect(a.products[0].verdict).toBe('yes')
    expect(a.date).toBe('2026-10-12')
  })
})

describe('analyzeEmail', () => {
  it('gibt der KI den lesbaren Text und übersteht Fehler der KI', async () => {
    let sent = ''
    const a = await analyzeEmail(MAIL, {
      readWithAi: async (t) => {
        sent = t
        throw new Error('weg')
      },
    })
    expect(sent).toContain('unser Bergkäse ist glutenfrei')
    expect(a.source).toBe('regeln')
  })
})

describe('Posteingang', () => {
  it('baut aus der abgelegten Mail einen Text mit Kopfzeilen, den der Leser versteht', () => {
    const raw = inboxRaw({ subject: 'WG: Anfrage', forwarded_by_email: 'ulf@example.de', received_at: '2026-11-30T10:00:00Z', body: MAIL })
    const p = parseEmail(raw)
    expect(p.fromEmail).toBe('service@kaese-beispiel.de')
    expect(p.verdict).toBe('yes')
  })
  it('warnt, wenn der Absender nicht bestätigt ist', () => {
    expect(authWarning({ spf: 'pass', dkim: 'fail' })).toBeNull()
    expect(authWarning({ spf: 'fail', dkim: 'none', dmarc: 'fail' })).toMatch(/nicht sicher/)
    expect(authWarning({})).toBeNull()
  })
})

describe('Kontakt', () => {
  it('leitet die Domain aus der Absender-Adresse ab, bei Freemail aus der Website', () => {
    const a = mergeAnalysis(parseEmail(MAIL), { ...AI, contact_email: 'qs@kaeserei-beispiel.de', applies_to_all: true, scope_quote: 'Alle unsere Käse sind glutenfrei.' })
    expect(a.domain).toBe('kaeserei-beispiel.de')
    expect(a.wholeRange).toBe('Alle unsere Käse sind glutenfrei.')
    const b = mergeAnalysis(parseEmail(MAIL), { ...AI, contact_email: 'kaeserei@gmail.com', website: 'www.kaeserei.de' })
    expect(b.domain).toBe('kaeserei.de')
    expect(b.wholeRange).toBeNull()
  })
})

describe('Regeln des Herstellers (Gruppen und Ausnahmen)', () => {
  it('liest Gruppen mit Ausnahmen aus der KI-Antwort', () => {
    const a = mergeAnalysis(parseEmail(MAIL), {
      ...AI,
      applies_to_all: true,
      scope_quote: 'Monogewürze sind glutenfrei, außer Röstzwiebeln.',
      scopes: [
        { label: 'Monogewürze', kind: 'mono', include_terms: [], exclude_terms: ['Röstzwiebeln'], quote: 'Monogewürze sind glutenfrei, außer Röstzwiebeln.' },
        { label: 'Gewürzmischungen', kind: 'mischung', include_terms: [], exclude_terms: [], quote: 'Mischungen ohne glutenhaltige Zutaten sind glutenfrei.' },
      ],
    })
    expect(a.scopes.map((s) => [s.label, s.kind, s.excludeTerms])).toEqual([
      ['Monogewürze', 'mono', ['Röstzwiebeln']],
      ['Gewürzmischungen', 'mischung', []],
    ])
  })
  it('ohne Inhalt keine Regeln', () => {
    expect(mergeAnalysis(parseEmail(MAIL), { ...AI, applies_to_all: false, scopes: [{ label: 'x', kind: 'alle', include_terms: [], exclude_terms: [], quote: '' }] }).scopes).toEqual([])
  })
})


describe('Nur Bedingungen, keine einzelnen Produkte (Beispiel Fuchs)', () => {
  it('liefert Regeln mit Bedingung, auch ohne „gilt für alles“', () => {
    const a = mergeAnalysis(parseEmail(MAIL), {
      ...AI,
      applies_to_all: false,
      products: [],
      scopes: [
        { label: 'Monogewürze', kind: 'mono', include_terms: [], exclude_terms: ['Röstzwiebeln'], condition: 'außer den genannten Ausnahmen', quote: 'Monogewürze sind glutenfrei, außer Röstzwiebeln.' },
        { label: 'Gewürzmischungen', kind: 'mischung', include_terms: [], exclude_terms: [], condition: 'nur wenn keine glutenhaltigen Zutaten enthalten sind', quote: 'Mischungen sind glutenfrei, wenn sie keine glutenhaltigen Zutaten enthalten.' },
      ],
    })
    expect(a.products).toEqual([])
    expect(a.scopes.map((s) => [s.label, s.condition])).toEqual([
      ['Monogewürze', 'außer den genannten Ausnahmen'],
      ['Gewürzmischungen', 'nur wenn keine glutenhaltigen Zutaten enthalten sind'],
    ])
    expect(a.wholeRange).toMatch(/Monogewürze sind glutenfrei/)
  })
})
