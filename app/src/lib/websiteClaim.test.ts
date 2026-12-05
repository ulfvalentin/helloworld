import { describe, expect, it } from 'vitest'
import type { ManufacturerResult } from './manufacturer'
import { websiteGlutenFreeClaim } from './websiteClaim'

const page = (over: Partial<ManufacturerResult> = {}): ManufacturerResult => ({
  found: true,
  sourceUrl: 'https://www.mondamin-sweet-dishes.de/produkt/feine-speisestaerke-25kg',
  title: 'Feine Speisestärke',
  ingredients: 'Maisstärke',
  glutenStatements: ['Es ist glutenfrei.'],
  allergens: null,
  exact: true,
  message: '',
  ...over,
})

describe('websiteGlutenFreeClaim', () => {
  it('erkennt „Es ist glutenfrei.“ auf der genauen Produktseite', () => {
    expect(websiteGlutenFreeClaim(page())?.statement).toBe('Es ist glutenfrei.')
  })
  it('keine Zusage bei Einschränkung oder Verneinung', () => {
    expect(websiteGlutenFreeClaim(page({ glutenStatements: ['Es ist glutenfrei.', 'Kann Spuren von Gluten enthalten.'] }))).toBeNull()
    expect(websiteGlutenFreeClaim(page({ glutenStatements: ['Nicht glutenfrei.'] }))).toBeNull()
  })
  it('keine Zusage bei ähnlichem Produkt oder Händlerseite', () => {
    expect(websiteGlutenFreeClaim(page({ exact: false }))).toBeNull()
    expect(websiteGlutenFreeClaim(page({ source: 'haendler' }))).toBeNull()
    expect(websiteGlutenFreeClaim(null)).toBeNull()
  })
})

describe('Fundstelle', () => {
  it('nutzt die Seite, auf der die Aussage steht', () => {
    const c = websiteGlutenFreeClaim(page({ statementUrl: 'https://www.mondamin-sweet-dishes.de/ueber-mondamin' }))
    expect(c?.url).toBe('https://www.mondamin-sweet-dishes.de/ueber-mondamin')
  })
})
