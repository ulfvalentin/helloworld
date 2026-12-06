import { afterEach, describe, expect, it } from 'vitest'
import { setRules } from './rules'
import { changesAfterRules } from './statusChanges'
import { withStatus } from './repository'
import type { Product } from '../types'

const base = { barcode: null, label_text: null, certified_label: false, certification_note: null, image_url: null, status_reasons: [], created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', info_updated_at: '2026-12-01T00:00:00Z', confirmations: [] }
const product = (id: string, name: string, ingredients: string, brand = 'Fuchs'): Product =>
  withStatus({ ...base, id, name, brand, ingredients_text: ingredients } as unknown as Omit<Product, 'status' | 'status_reasons'>) as Product

describe('Neubewertung aller Produkte nach neuen Regeln', () => {
  afterEach(() => setRules([]))
  it('nennt nur die Produkte, deren Einstufung sich ändert', () => {
    setRules([])
    const before = [product('1', 'Pfeffer', 'Pfeffer'), product('2', 'Grillgewürz', 'Salz, Paprika'), product('3', 'Reis', 'Reis', 'Anders')]
    expect(before.map((p) => p.status)).toEqual(['unknown', 'unknown', 'unknown'])
    setRules([
      { id: 'a', manufacturer: 'Fuchs', domain: 'fuchs.de', rule: 'sortiment_glutenfrei', quote: 'Monogewürze sind glutenfrei', source_url: null, confirmed_at: '2026-12-01', scope: 'Monogewürze', scope_terms: null, exclude_terms: null, ingredient_kind: 'mono', verdict: 'yes' },
      { id: 'b', manufacturer: 'Fuchs', domain: 'fuchs.de', rule: 'sortiment_glutenfrei', quote: 'Mischungen: Spuren möglich', source_url: null, confirmed_at: '2026-12-01', scope: 'Mischungen', scope_terms: null, exclude_terms: null, ingredient_kind: 'mischung', verdict: 'no' },
    ])
    const changes = changesAfterRules(before, 'Neue Regel von Fuchs')
    expect(changes.map((c) => [c.change.product_id, c.change.old_status, c.change.new_status])).toEqual([
      ['1', 'unknown', 'verified_gluten_free'],
      ['2', 'unknown', 'contains_gluten'],
    ])
    expect(changes[0].change.reason).toBe('Neue Regel von Fuchs')
  })
  it('ohne Änderung der Regeln ändert sich nichts', () => {
    expect(changesAfterRules([product('1', 'Pfeffer', 'Pfeffer')], 'x')).toEqual([])
  })
})

describe('Hinweis an allen Produkten des Herstellers', () => {
  afterEach(() => setRules([]))
  it('markiert alle Produkte des Herstellers zum Prüfen, auch ohne geänderte Einstufung', async () => {
    const { recheckAfterRules } = await import('./statusChanges')
    setRules([])
    const before = [product('1', 'Kräuter der Provence', 'Thymian, Rosmarin, Oregano', 'Fuchs'), product('2', 'Reis', 'Reis', 'Anders')]
    setRules([{ id: 'a', manufacturer: 'Fuchs Gruppe', domain: null, rule: 'sortiment_glutenfrei', quote: 'Mischungen ohne Gluten-Zutat sind glutenfrei', source_url: null, confirmed_at: '2026-12-06', scope: 'Gewürzmischungen', scope_terms: null, exclude_terms: null, ingredient_kind: 'mischung', verdict: 'yes' }])
    const r = await recheckAfterRules(before, 'Neue Regeln von Fuchs Gruppe', { maker: { manufacturer: 'Fuchs Gruppe' }, mailId: 'm1', summary: '• Gewürzmischungen: glutenfrei' })
    expect(r.changes.map((c) => [c.change.product_id, c.change.kind, c.change.new_status, c.change.mail_id])).toEqual([['1', 'aenderung', 'verified_gluten_free', 'm1']])
  })
  it('„Fuchs“ gehört zu „Fuchs Gruppe“', async () => {
    const { isMakerProduct } = await import('./rules')
    expect(isMakerProduct({ manufacturer: 'Fuchs Gruppe' }, { brand: 'Fuchs' })).toBe(true)
    expect(isMakerProduct({ manufacturer: 'Fuchs Gruppe' }, { brand: 'Dr. Oetker' })).toBe(false)
  })
  it('Produkt ohne Änderung, aber vom Hersteller: zum Prüfen markiert', async () => {
    const { recheckAfterRules } = await import('./statusChanges')
    setRules([])
    const before = [product('1', 'Kräuter', 'Thymian', 'Fuchs')] // keine Mischung nach Regel (1 Zutat) → bleibt unbekannt
    setRules([{ id: 'a', manufacturer: 'Fuchs', domain: null, rule: 'sortiment_glutenfrei', quote: 'x', source_url: null, confirmed_at: '2026-12-06', scope: 'Gewürzmischungen', scope_terms: null, exclude_terms: null, ingredient_kind: 'mischung', verdict: 'yes' }])
    const r = await recheckAfterRules(before, 'Neue Regeln', { maker: { manufacturer: 'Fuchs' }, summary: 's' })
    expect(r.changes.map((c) => c.change.kind)).toEqual(['pruefen'])
  })
})
