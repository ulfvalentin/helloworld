import { describe, expect, it } from 'vitest'
import { reconcile } from './reconcile'

describe('vollständigere Liste gewinnt', () => {
  it('zeigt die Liste mit allen Zutaten, wenn die Hersteller-Seite nur einen Teil nennt', () => {
    const hersteller = { source: 'hersteller' as const, items: ['Zucker', 'Kakaobutter'], text: 'Zucker, Kakaobutter', exact: true, quality: 'gut' as const }
    const foto = { source: 'foto' as const, items: ['Zucker', 'Kakaobutter', 'Magermilchpulver', 'Maisstärke'], text: 'Zucker, Kakaobutter, Magermilchpulver, Maisstärke', quality: 'gut' as const }
    expect(reconcile([hersteller, foto]).chosen?.source).toBe('foto')
  })
})
