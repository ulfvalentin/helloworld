import { describe, expect, it } from 'vitest'
import { contactDomain, hostOf } from './contact'
import { inquiryLink, productContact } from '../components/ProductDetail'

describe('contact', () => {
  it('hostOf', () => {
    expect(hostOf('https://www.Wankwai.de/products/x')).toBe('wankwai.de')
    expect(hostOf('www.beispiel.de')).toBe('beispiel.de')
    expect(hostOf('')).toBeNull()
  })
  it('contactDomain', () => {
    expect(contactDomain('info@mail.wilms.de')).toBe('wilms.de')
    expect(contactDomain('a@gmx.de', 'https://www.firma.de')).toBe('firma.de')
    expect(contactDomain(null, null)).toBeNull()
  })
  it('productContact nimmt Produkt, sonst neueste Bestätigung', () => {
    const conf = { id: '1', product_id: 'p', confirmed_at: '2026-01-01', confirms_gluten_free: true, contact: null, note: null, created_at: '', contact_email: 'qs@firma.de' }
    expect(productContact({ contact_domain: null, contact_email: null, confirmations: [conf] })).toEqual({ domain: 'firma.de', email: 'qs@firma.de' })
    expect(productContact({ contact_domain: 'x.de', contact_email: 'a@x.de', confirmations: [conf] })).toEqual({ domain: 'x.de', email: 'a@x.de' })
  })
  it('inquiryLink baut eine Anfrage-Mail', () => {
    const l = inquiryLink('qs@firma.de', { name: 'Ketjap Manis', brand: 'Wan Kwai', barcode: '123' })
    expect(l.startsWith('mailto:qs@firma.de?subject=')).toBe(true)
    expect(decodeURIComponent(l)).toContain('„Wan Kwai Ketjap Manis“ (EAN 123)')
  })
})
