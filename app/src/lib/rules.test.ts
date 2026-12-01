import { describe, expect, it } from 'vitest'
import { classify } from './classify'

const now = new Date('2026-12-01T00:00:00Z')
const conf = (approved_at: string | null | undefined, confirms = true) => ({ confirmed_at: '2026-11-20', confirms_gluten_free: confirms, approved_at })

describe('Freigabe von Herstellerbestätigungen', () => {
  it('eine wartende Bestätigung zählt noch nicht', () => {
    const r = classify({ ingredientsText: 'Reis, Salz', confirmations: [conf(null)], now })
    expect(r.status).toBe('unverified_gluten_free')
    expect(r.reasons.join(' ')).toMatch(/wartet noch auf Freigabe/)
  })
  it('freigegeben (oder alte Datenbank ohne Feld) zählt', () => {
    expect(classify({ ingredientsText: 'Reis', confirmations: [conf('2026-11-21')], now }).status).toBe('verified_gluten_free')
    expect(classify({ ingredientsText: 'Reis', confirmations: [conf(undefined)], now }).status).toBe('verified_gluten_free')
  })
  it('eine Absage gilt sofort, auch ohne Freigabe', () => {
    expect(classify({ ingredientsText: 'Reis', confirmations: [conf(null, false)], now }).status).toBe('may_contain_gluten')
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
    expect(classify({ ingredientsText: 'Reis. Kann Spuren von Weizen enthalten.', manufacturerRule: rule, now }).status).toBe('may_contain_gluten')
    expect(classify({ ingredientsText: 'Weizenmehl', manufacturerRule: rule, now }).status).toBe('contains_gluten')
  })
  it('unsicher gelesene Zutaten bleiben unbekannt', () => {
    expect(classify({ ingredientsText: 'Reis', ingredientsReliable: false, manufacturerRule: rule, now }).status).toBe('unknown')
  })
})
