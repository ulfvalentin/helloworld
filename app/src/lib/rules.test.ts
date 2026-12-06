import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { classify } from './classify'
import { ingredientCount, rulesFor, setRules } from './rules'

const now = new Date('2026-12-01T00:00:00Z')
const conf = (approved_at: string | null | undefined, confirms = true) => ({ confirmed_at: '2026-11-20', confirms_gluten_free: confirms, approved_at })

describe('Herstellerbestätigung (1a) braucht keine Admin-Freigabe', () => {
  it('zählt sofort', () => {
    expect(classify({ ingredientsText: 'Reis', confirmations: [conf(null)], now }).status).toBe('verified_gluten_free')
    expect(classify({ ingredientsText: 'Reis', confirmations: [conf(undefined)], now }).status).toBe('verified_gluten_free')
  })
  it('eine Absage gilt sofort (Stufe Gluten)', () => {
    expect(classify({ ingredientsText: 'Reis', confirmations: [conf(null, false)], now }).status).toBe('contains_gluten')
  })
  it('gilt nur ohne glutenhaltige Zutat; „glutenfreie Weizenstärke“ zählt nicht als Gluten-Zutat', () => {
    expect(classify({ ingredientsText: 'Weizenmehl', confirmations: [conf(null)], now }).status).toBe('contains_gluten')
    expect(classify({ ingredientsText: 'Reis, glutenfreie Weizenstärke', confirmations: [conf(null)], now }).status).toBe('verified_gluten_free')
  })
  it('nach 6 Monaten: bitte erneuern', () => {
    expect(classify({ ingredientsText: 'Reis', confirmations: [{ ...conf(null), confirmed_at: '2026-01-01' }], now }).status).toBe('renew_gluten_free')
  })
})

describe('Freigabe nur bei 1c und 1d', () => {
  const rule = { manufacturer: 'Beispiel', quote: 'Spuren kennzeichnen wir immer.' }
  it('1c: Spuren anderer Lebensmittel, nicht Gluten – ohne Freigabe nicht sicher, mit Freigabe sicher glutenfrei', () => {
    const base = { ingredientsText: 'Reis. Kann Spuren von Milch enthalten.', now }
    const pending = classify({ ...base, releasedAt: null })
    expect(pending.status).toBe('unknown')
    expect(pending.pendingRelease).toBe(true)
    expect(pending.reasons.join(' ')).toMatch(/Neues Produkt, Überprüfung ausstehend/)
    expect(classify({ ...base, releasedAt: '2026-11-21T10:00:00Z', checkedAt: '2026-11-21' }).status).toBe('verified_gluten_free')
  })
  it('1d: Regel ohne Spurenhinweis – ebenfalls erst nach Freigabe', () => {
    expect(classify({ ingredientsText: 'Reis, Salz', manufacturerRule: rule, releasedAt: null, now }).pendingRelease).toBe(true)
    expect(classify({ ingredientsText: 'Reis, Salz', manufacturerRule: rule, releasedAt: '2026-11-21T10:00:00Z', now }).status).toBe('verified_gluten_free')
  })
  it('freigegeben, aber über 6 Monate her: bitte erneuern', () => {
    expect(classify({ ingredientsText: 'Reis. Kann Spuren von Milch enthalten.', releasedAt: '2026-01-02T10:00:00Z', checkedAt: '2026-01-02', now }).status).toBe('renew_gluten_free')
  })
  it('saubere Liste ohne Bestätigung: nicht sicher bewertbar (Stufe 3), ohne Freigabe-Hinweis', () => {
    const r = classify({ ingredientsText: 'Reis, Salz', releasedAt: null, now })
    expect(r.status).toBe('unknown')
    expect(r.pendingRelease).toBe(false)
  })
})

describe('Hersteller-Regel „Spuren werden immer ausgewiesen“', () => {
  const rule = { manufacturer: 'Beispiel', quote: 'Spuren kennzeichnen wir immer.' }
  it('ohne Spurenhinweis: sicher glutenfrei', () => {
    const r = classify({ ingredientsText: 'Reis, Salz', manufacturerRule: rule, now })
    expect(r.status).toBe('verified_gluten_free')
    expect(r.reasons.join(' ')).toMatch(/weist Spuren laut eigener Aussage immer aus/)
  })
  it('mit Spurenhinweis bleibt es bei Spuren, mit Gluten bei Gluten', () => {
    expect(classify({ ingredientsText: 'Reis. Kann Spuren von Weizen enthalten.', manufacturerRule: rule, now }).status).toBe('contains_gluten')
    expect(classify({ ingredientsText: 'Weizenmehl', manufacturerRule: rule, now }).status).toBe('contains_gluten')
  })
  it('unsicher gelesene Zutaten bleiben unbekannt', () => {
    expect(classify({ ingredientsText: 'Reis', ingredientsReliable: false, manufacturerRule: rule, now }).status).toBe('unknown')
  })
})

describe('Sortiment-Regeln mit Gruppen und Ausnahmen (Beispiel Fuchs)', () => {
  const base = { id: 'x', domain: 'fuchs.de', quote: 'Alle Monogewürze sind glutenfrei, außer Röstzwiebeln.', source_url: null, confirmed_at: '2026-11-20', scope: null, scope_terms: null }
  const mono = { ...base, id: 'm', manufacturer: 'Fuchs', rule: 'sortiment_glutenfrei' as const, ingredient_kind: 'mono' as const, exclude_terms: ['Röstzwiebeln'], scope: 'Monogewürze' }
  const mix = { ...base, id: 'g', manufacturer: 'Fuchs', rule: 'sortiment_glutenfrei' as const, ingredient_kind: 'mischung' as const, exclude_terms: null, scope: 'Gewürzmischungen' }
  const p = (name: string, ingredients: string) => ({ name, brand: 'Fuchs', ingredients_text: ingredients })
  const status = (name: string, ingredients: string) => classify({ ingredientsText: ingredients, ...rulesFor(p(name, ingredients)), checkedAt: '2026-12-01', now })
  beforeEach(() => setRules([mono, mix]))
  afterEach(() => setRules([]))

  it('zählt Zutaten', () => {
    expect(ingredientCount('Zutaten: Pfeffer')).toBe(1)
    expect(ingredientCount('Salz, Paprika (süß, geräuchert), Knoblauch.')).toBe(3)
    expect(ingredientCount(null)).toBe(0)
  })
  it('Monogewürz ohne Ausnahme: sicher glutenfrei (1a)', () => {
    expect(status('Pfeffer schwarz', 'Pfeffer').status).toBe('verified_gluten_free')
  })
  it('Monogewürz auf der Ausnahmeliste: Gluten (4b)', () => {
    const r = status('Röstzwiebeln', 'Zwiebeln')
    expect(r.status).toBe('contains_gluten')
    expect(r.reasons.join(' ')).toMatch(/Ausnahme/)
  })
  it('Gewürzmischung ohne Gluten-Zutat: sicher glutenfrei, mit Gluten-Zutat: Gluten', () => {
    expect(status('Grillgewürz', 'Salz, Paprika, Knoblauch').status).toBe('verified_gluten_free')
    expect(status('Hähnchengewürz', 'Salz, Weizenmehl, Paprika').status).toBe('contains_gluten')
  })
  it('anderer Hersteller: keine Regel', () => {
    expect(classify({ ingredientsText: 'Pfeffer', ...rulesFor({ name: 'Pfeffer', brand: 'Anders', ingredients_text: 'Pfeffer' }), now }).status).toBe('unknown')
  })
})

describe('Quelle zum Nachprüfen', () => {
  it('nennt die Fundstelle der Website-Aussage in der Begründung', () => {
    const r = classify({
      ingredientsText: 'Mais',
      confirmations: [{ confirmed_at: '2026-11-20', confirms_gluten_free: true, contact: 'Hersteller-Website', note: 'Hersteller-Website https://www.beispiel.de/ueber-uns: „Es ist glutenfrei.“' }],
      now,
    })
    expect(r.status).toBe('verified_gluten_free')
    expect(r.reasons.join(' ')).toMatch(/Quelle: https:\/\/www\.beispiel\.de\/ueber-uns/)
  })
})

describe('Quelle bei jeder Herstellerangabe', () => {
  const c = { confirmed_at: '2026-11-20', confirms_gluten_free: true }
  it('Mail: nennt Absender und Betreff', () => {
    const r = classify({ ingredientsText: 'Mais', confirmations: [{ ...c, contact_name: 'Frau Muster', contact_email: 'qs@hersteller.de', note: 'E-Mail „Anfrage Popcorn“' }], now })
    expect(r.reasons.join(' ')).toMatch(/Quelle: Antwort des Herstellers per E-Mail \(Frau Muster, qs@hersteller\.de\) – E-Mail „Anfrage Popcorn“/)
  })
  it('Website-Aussage ohne Adresse in der Notiz: nimmt die Website des Produkts', () => {
    const r = classify({ ingredientsText: 'Mais', confirmations: [{ ...c, contact: 'Hersteller-Website', note: null }], sourceUrl: 'https://www.hersteller.de/popcorn', now })
    expect(r.reasons.join(' ')).toMatch(/Quelle: https:\/\/www\.hersteller\.de\/popcorn/)
  })
  it('Logo: nennt das Foto als Quelle', () => {
    expect(classify({ ingredientsText: 'Mais', certifiedLabel: true, now }).reasons.join(' ')).toMatch(/Quelle: Foto der Packung/)
  })
})

describe('Regel „nicht glutenfrei“ (Beispiel Fuchs: rot = Spuren möglich)', () => {
  const rot = { id: 'r', manufacturer: 'Fuchs', domain: 'fuchs.de', rule: 'sortiment_glutenfrei' as const, quote: 'Rot: Würzmischungen (mit Shrimps, Fisch etc.)', source_url: null, confirmed_at: '2026-11-20', scope: 'Würzmischungen rot', scope_terms: ['würz'], exclude_terms: null, ingredient_kind: 'mischung' as const, verdict: 'no' as const }
  const gruen = { ...rot, id: 'g', quote: 'Monogewürze sind glutenfrei.', scope: 'Monogewürze', scope_terms: null, ingredient_kind: 'mono' as const, verdict: 'yes' as const }
  beforeEach(() => setRules([rot, gruen]))
  afterEach(() => setRules([]))
  const st = (name: string, ing: string) => classify({ ingredientsText: ing, ...rulesFor({ name, brand: 'Fuchs', ingredients_text: ing }), checkedAt: '2026-12-01', now })
  it('Gruppe mit Aussage „nicht glutenfrei“: Gluten (Spuren möglich)', () => {
    const r = st('Würzmischung Meeresfrüchte', 'Salz, Shrimps, Paprika')
    expect(r.status).toBe('contains_gluten')
    expect(r.reasons.join(' ')).toMatch(/nicht glutenfrei zugesichert/)
  })
  it('Monogewürz: weiterhin glutenfrei', () => {
    expect(st('Pfeffer', 'Pfeffer').status).toBe('verified_gluten_free')
  })
})

describe('Admin legt Einstufung fest (Grund und Quelle)', () => {
  const adm = (yes: boolean) => ({ confirmed_at: '2026-12-06', confirms_gluten_free: yes, contact: 'Admin-Einstufung', note: 'Grund: Hersteller bestätigt am Telefon · Quelle: Telefonat 5.12.' })
  it('glutenfrei: Stufe 1 mit Hinweis auf Grund und Quelle', () => {
    const r = classify({ ingredientsText: 'Mais', confirmations: [adm(true)], now })
    expect(r.status).toBe('verified_gluten_free')
    expect(r.reasons.join(' ')).toMatch(/Ein Admin hat das Produkt am 2026-12-06 als glutenfrei festgelegt.*Quelle: Telefonat/)
  })
  it('nicht glutenfrei: Stufe 4 mit Grund und Quelle', () => {
    const r = classify({ ingredientsText: 'Mais', confirmations: [adm(false)], now })
    expect(r.status).toBe('contains_gluten')
    expect(r.reasons.join(' ')).toMatch(/als NICHT glutenfrei festgelegt.*Grund: Hersteller bestätigt/)
  })
})
