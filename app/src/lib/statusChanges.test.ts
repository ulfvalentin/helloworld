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
