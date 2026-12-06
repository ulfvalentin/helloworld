import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  brandSlug,
  extractAllergens,
  extractGlutenStatements,
  productGlutenStatements,
  extractIngredients,
  findProductInfo,
  isIdentified,
  isPrivateAddress,
  nameTokens,
  candidateSites,
  classifyHit,
  isForeignPage,
  geminiSearch,
  rankHits,
  extractImage,
  parsePage,
  pickBest,
  relevance,
} from './product-info'

describe('isPrivateAddress', () => {
  it('sperrt interne Adressen', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.0.10', '169.254.169.254', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '100.64.0.1']) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
  })
  it('lässt öffentliche Adressen durch', () => {
    for (const ip of ['8.8.8.8', '172.32.0.1', '93.184.216.34', '2606:4700:4700::1111']) {
      expect(isPrivateAddress(ip), ip).toBe(false)
    }
  })
})

describe('findProductInfo – Sicherheit', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('ruft nie interne oder Nicht-HTTP-Adressen ab', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'))
    vi.stubGlobal('fetch', fetchMock)
    const result = await findProductInfo({
      name: 'Foo Bar',
      urls: ['http://127.0.0.1/', 'http://localhost:3000/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'file:///etc/passwd', 'https://user:pw@example.com/', 'http://example.com:8080/'],
    })
    expect(result.found).toBe(false)
    const called = fetchMock.mock.calls.map((c) => String(c[0]))
    expect(called.filter((u) => /127\.0\.0\.1|localhost|169\.254|\[::1\]|^file:|user:pw|:8080/.test(u))).toEqual([])
  })

  it('verlangt Name, Barcode oder Zutatenwörter zum Suchen', async () => {
    vi.stubGlobal('fetch', vi.fn())
    const result = await findProductInfo({ brand: 'Foo', urls: [] })
    expect(result.found).toBe(false)
    expect(result.message).toMatch(/fehlen/)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('extractIngredients', () => {
  it('liest eine Zutatenliste samt Überschrift-Wiederholung und stoppt vor dem Folgeabschnitt', () => {
    const text = 'Pad Thai\nZutatenliste\nZutaten: Glukosesirup, Zucker, Wasser, 8% fettarmes Kakaopulver, Speisesalz.\nNährwerte\nBrennwert 1779 kJ'
    expect(extractIngredients(text)).toBe('Glukosesirup, Zucker, Wasser, 8% fettarmes Kakaopulver, Speisesalz.')
  })

  it('schneidet angeklebte Seitenreste ab', () => {
    const text = 'Zutaten: Reismehl (91%), Tapiokamehl, Speisesalz Information Füllmenge: 0.3 kg Gebinde: 0.3 kg Beutel'
    expect(extractIngredients(text)).toBe('Reismehl (91%), Tapiokamehl, Speisesalz')
  })

  it('schneidet Lagerung und Zubereitung ab', () => {
    expect(extractIngredients('Zutaten: Reismehl, Salz Lagerung: trocken lagern Zubereitung: kochen')).toBe('Reismehl, Salz')
    expect(extractIngredients('Zutaten:\nReismehl, Salz\nTrocken lagern\nNährwerte')).toBe('Reismehl, Salz')
  })

  it('findet nichts ohne Zutatenüberschrift', () => {
    expect(extractIngredients('Unsere Nudeln sind lecker, bunt und gesund.')).toBeNull()
  })
})

describe('extractGlutenStatements / extractAllergens', () => {
  it('liefert Sätze mit „Gluten“ und kürzt Wirrwarr auf einen Ausschnitt', () => {
    const long = 'x'.repeat(150) + ' vegan glutenfrei ' + 'y'.repeat(150)
    const [s] = extractGlutenStatements(`Alle Produkte sind glutenfrei.\n${long}`)
    expect(extractGlutenStatements(`Alle Produkte sind glutenfrei.\n${long}`)).toContain('Alle Produkte sind glutenfrei.')
    expect(s.length).toBeLessThanOrEqual(120)
  })
  it('liest Allergenhinweise', () => {
    expect(extractAllergens('Allergene: Enthält Sellerie.\nAnderes')).toBe('Enthält Sellerie.')
  })
})

describe('Relevanz', () => {
  const page = (title: string, ingredients: string | null, text = '') => ({
    url: 'https://hersteller.de/produkt', title, h1: title, text, ingredients, glutenStatements: [], allergens: null, links: [],
  })

  it('Namenswörter ohne Marke', () => {
    expect(nameTokens('Bamboo Garden Pad Thai Reis Nudeln', 'Bamboo Garden')).toEqual(['pad', 'thai', 'reis', 'nudel'])
    expect(brandSlug('Bamboo Garden, Kattus')).toBe('bamboogarden')
  })

  it('passender Produktname in der Überschrift → relevant', () => {
    const q = { name: 'Pad Thai Reisnudeln', brand: 'Bamboo Garden', urls: [] }
    expect(relevance(page('Pad Thai Reisnudel Sticks', 'Reismehl'), q)).toBeGreaterThanOrEqual(2) // Singular/Plural
    expect(relevance(page('Pad Thai Reisnudeln 300 g', 'Reismehl'), q)).toBeGreaterThanOrEqual(2)
    expect(relevance(page('Udon Nudeln', 'Weizenmehl'), q)).toBeLessThan(2)
  })

  it('Barcode im Seitentext genügt', () => {
    expect(relevance(page('Irgendwas', 'Reis', 'EAN 4023900545644'), { barcode: '4023900545644', urls: [] })).toBeGreaterThanOrEqual(3)
  })

  it('Zutatenwörter vom Foto erkennen das Produkt ohne Namen', () => {
    const q = { brand: 'Oatly', urls: [], hints: ['Wasser', 'Hafer', 'Rapsöl', 'Säureregulator', 'Dikaliumphosphat'] }
    const right = page('Oat drink', 'Wasser, HAFER 10%, Rapsöl, Säureregulator (Dikaliumphosphat), Salz')
    const wrong = page('Oat drink choco', 'Wasser, Hafer, Zucker, Kakao')
    expect(relevance(right, q)).toBeGreaterThanOrEqual(2)
    expect(relevance(wrong, q)).toBeLessThan(2)
  })

  it('ein ähnliches Produkt, dem ein Zutatenwort fehlt, wird nicht übernommen (Hafercreme statt Haferdrink)', () => {
    const q2 = { brand: 'Oatly', urls: [], hints: ['Wasser', 'Hafer', 'Rapsöl', 'Säureregulator', 'Dikaliumphosphat'] }
    // echte Zutaten der Oatly Hafercreme: vier von fünf Wörtern passen, „Dikaliumphosphat“ fehlt
    const cream = page('Creamy Oat', 'Wasser, Rapsöl*, HAFER* 9%, Emulgator (Lecithine*), Säureregulator (Calciumcarbonat), Meersalz.')
    expect(relevance(cream, q2)).toBeLessThan(2)
    expect(pickBest([cream], q2).hit).toBeNull()
  })
})

describe('parsePage', () => {
  const html = `<html><head><title>Pad Thai &amp; mehr</title></head><body>
    <h1>Pad Thai Reisnudeln</h1><script>var zutaten = "nope";</script>
    <div>Zutaten:</div><div>Reismehl (91%), Tapiokamehl, Speisesalz</div><div>Nährwerte je 100 g</div>
    <p>Von Natur aus glutenfrei.</p>
    <a href="/produkte/udon">Udon</a><a href="/bild.jpg">Bild</a></body></html>`

  it('liest Titel, Zutaten, Gluten-Aussage und interne Links', () => {
    const p = parsePage('https://hersteller.de/start', html)
    expect(p.title).toBe('Pad Thai & mehr')
    expect(p.h1).toBe('Pad Thai Reisnudeln')
    expect(p.ingredients).toBe('Reismehl (91%), Tapiokamehl, Speisesalz')
    expect(p.glutenStatements).toEqual(['Von Natur aus glutenfrei.'])
    expect(p.links.map((l) => l.href)).toEqual(['https://hersteller.de/produkte/udon'])
  })
})

describe('pickBest', () => {
  const page = (url: string, ingredients: string) => ({
    url, title: 'Oat drink', h1: 'Oat drink', text: '', ingredients, glutenStatements: [], allergens: null, links: [],
  })
  const q = { brand: 'Oatly', urls: [], hints: ['Wasser', 'Hafer', 'Rapsöl', 'Säureregulator', 'Dikaliumphosphat'] }

  it('übernimmt den eindeutig besten Treffer', () => {
    const r = pickBest([page('a', 'Wasser, Hafer 10%, Rapsöl, Säureregulator (Dikaliumphosphat)'), page('b', 'Wasser, Hafer, Zucker')], q)
    expect(r.hit?.page.url).toBe('a')
    expect(r.ambiguous).toBe(false)
    expect(r.exact).toBe(false) // nur Zutatenwörter: ähnlich, aber nicht nachweislich dasselbe Produkt
  })

  it('verweigert bei gleich guten Treffern, die sich bei glutenrelevanten Zutaten unterscheiden', () => {
    const r = pickBest(
      [
        page('haferdrink', 'Wasser, Hafer 10%, Rapsöl, Säureregulator (Dikaliumphosphat), Calciumcarbonat'),
        page('mix', 'Wasser, Hafer 10%, Weizenmehl, Rapsöl, Säureregulator (Dikaliumphosphat)'),
      ],
      q,
    )
    expect(r.hit).toBeNull()
    expect(r.ambiguous).toBe(true)
  })

  it('übernimmt ähnliche Produkte mit gleichen glutenrelevanten Zutaten, aber nicht als exakt', () => {
    const r = pickBest(
      [
        page('haferdrink', 'Wasser, Hafer 10%, Rapsöl, Säureregulator (Dikaliumphosphat), Zichorienwurzelfaser'),
        page('barista', 'Wasser, Hafer 10%, Rapsöl, Säureregulator (Dikaliumphosphat), Gellan'),
      ],
      q,
    )
    expect(r.hit).not.toBeNull()
    expect(r.exact).toBe(false)
  })

  it('doppelte Seiten mit gleicher Zutatenliste sind nicht mehrdeutig', () => {
    const list = 'Wasser, Hafer 10%, Rapsöl, Säureregulator (Dikaliumphosphat)'
    expect(pickBest([page('a', list), page('b', list)], q).hit).not.toBeNull()
  })

  it('exakt nur bei Barcode- oder Namenstreffer', () => {
    const p = page('a', 'Wasser, Hafer 10%, Rapsöl, Säureregulator (Dikaliumphosphat)')
    expect(pickBest([p], { ...q, name: 'Oat drink' }).exact).toBe(true)
    expect(pickBest([p], { ...q, name: 'Hafercreme' }).exact).toBe(false)
    expect(isIdentified({ ...p, text: 'EAN 7394376623042' }, { ...q, barcode: '7394376623042' })).toBe(true)
  })

  it('ein Barcode-Treffer setzt sich gegen ähnliche Seiten durch', () => {
    const withCode = { ...page('code', 'Wasser, Hafer, Rapsöl, Säureregulator (Dikaliumphosphat), X'), text: 'EAN 7394376623042' }
    const r = pickBest([withCode, page('other', 'Wasser, Hafer, Rapsöl, Säureregulator (Dikaliumphosphat), Y')], { ...q, barcode: '7394376623042' })
    expect(r.hit?.page.url).toBe('code')
  })
})

describe('extractImage', () => {
  const page = 'https://hersteller.de/produkte/ketjap'
  it('bevorzugt das Produktbild aus schema.org', () => {
    const html = `<meta property="og:image" content="https://hersteller.de/og.jpg"><script type="application/ld+json">{"@type":"Product","image":["/img/ketjap.jpg"]}</script>`
    expect(extractImage(page, html)).toBe('https://hersteller.de/img/ketjap.jpg')
  })
  it('nimmt sonst og:image, aber keine Logos und kein http', () => {
    expect(extractImage(page, '<meta property="og:image" content="https://hersteller.de/ketjap.png">')).toBe('https://hersteller.de/ketjap.png')
    expect(extractImage(page, '<meta property="og:image" content="https://hersteller.de/assets/logo.png">')).toBeNull()
    expect(extractImage(page, '<meta property="og:image" content="http://hersteller.de/ketjap.png">')).toBeNull()
  })
})

describe('candidateSites', () => {
  it('rät die Markenseite auch aus dem Produktnamen (Importeur als „Hersteller“)', () => {
    const sites = candidateSites({ name: 'Wan Kwai Ketjap Manis', brand: 'Importhaus Wilms / Impuls GmbH & Co. KG', urls: ['https://www.importhaus-wilms.de'] })
    expect(sites[0]).toBe('https://www.importhaus-wilms.de')
    expect(sites).toContain('https://wankwai.de/')
    expect(sites).toContain('https://www.wankwai.com/')
  })
  it('höchstens zehn Adressen', () => {
    expect(candidateSites({ name: 'Alpha Beta Gamma', brand: 'Delta Epsilon', urls: [] }).length).toBeLessThanOrEqual(10)
  })
})

describe('Suchtreffer nach Rangfolge', () => {
  const q = { name: 'Tic Tac Spearmint', brand: 'Ferrero', urls: ['https://www.ferrero.de'] }
  it('ordnet Marke, Verpackung, Händler und Supermarkt ein', () => {
    expect(classifyHit('https://www.tictac.com/de/produkte/spearmint', q)).toBe('marke')
    expect(classifyHit('https://www.ferrero.de/tic-tac', q)).toBe('marke')
    expect(classifyHit('https://shop.rewe.de/p/tic-tac/123', q)).toBe('supermarkt')
    expect(classifyHit('https://www.mega-einkaufsparadies.de/tic-tac', q)).toBe('haendler')
    expect(classifyHit('https://www.facebook.com/tictac', q)).toBeNull()
    expect(classifyHit('https://www.amazon.de/dp/1', q)).toBeNull()
  })
  it('Verpackungsadresse ohne Marke im Namen: nach der Markenseite, vor Händlern', () => {
    const k = { name: 'Wan Kwai Ketjap Manis', brand: '', urls: ['https://www.importhaus-wilms.de'] }
    const ranked = rankHits(['https://www.rewe.de/x', 'https://shop.example.de/ketjap', 'https://www.importhaus-wilms.de/produkte', 'https://wankwai.de/products/ketjap-manis-sauce'], k)
    expect(ranked.map((h) => h.kind)).toEqual(['marke', 'verpackung', 'haendler', 'supermarkt'])
  })
})

describe('geminiSearch', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('nutzt Google-Suche über Gemini und löst die Umleitungsadressen auf', async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('generateContent')) {
        const body = JSON.parse(init!.body as string)
        expect(body.tools).toEqual([{ google_search: {} }])
        return Response.json({
          candidates: [
            {
              content: { parts: [{ text: 'https://www.tictac.com/de/spearmint\nhttps://shop.rewe.de/p/tic-tac' }] },
              groundingMetadata: { groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc' } }] },
            },
          ],
        })
      }
      return new Response(null, { status: 302, headers: { location: 'https://www.ferrero.de/tic-tac-spearmint' } })
    })
    vi.stubGlobal('fetch', f)
    const ctx = { deadline: Date.now() + 20000, fetches: 0, checked: [] as string[] }
    const urls = await geminiSearch('Ferrero Tic Tac Spearmint', ctx, 'key')
    expect(urls).toEqual(['https://www.ferrero.de/tic-tac-spearmint', 'https://www.tictac.com/de/spearmint', 'https://shop.rewe.de/p/tic-tac'])
  })
  it('ohne Schlüssel: keine Suche', async () => {
    expect(await geminiSearch('x', { deadline: Date.now() + 1000, fetches: 0, checked: [] }, undefined)).toEqual([])
  })
})

describe('isForeignPage', () => {
  it('erkennt Seiten anderer Länder an Adresse oder Sprache', () => {
    expect(isForeignPage({ url: 'https://www.tictac.com/in/en/spearmint/' })).toBe(true)
    expect(isForeignPage({ url: 'https://www.tictac.com/de/de/product/spearmint/' })).toBe(false)
    expect(isForeignPage({ url: 'https://wankwai.de/products/ketjap', lang: 'de-DE' })).toBe(false)
    expect(isForeignPage({ url: 'https://brand.com/products/x', lang: 'en' })).toBe(true)
    expect(isForeignPage({ url: 'https://brand.de/produkte/x' })).toBe(false)
  })
})

describe('productGlutenStatements', () => {
  const text = [
    'Vegan, glutenfrei und allergenarm – ein Geschenk der Götter.',
    'Mondamin Feine Speisestärke ist ein praktischer Küchenhelfer.',
    'Es ist vegan.',
    'Es ist glutenfrei.',
  ].join('\n')
  it('nimmt Sätze, wenn davor das Produkt genannt wird', () => {
    expect(productGlutenStatements(text, ['feine', 'speisestark'])).toEqual(['Es ist glutenfrei.'])
  })
  it('ignoriert Aussagen ohne Bezug zum Produkt', () => {
    expect(productGlutenStatements(text, ['reismehl', 'nudel'])).toEqual([])
  })
})

describe('findProductInfo – alle Websites von der Packung', () => {
  afterEach(() => vi.unstubAllGlobals())
  const html = (title: string, ing: string, link = '') => `<html><head><title>${title}</title></head><body><h1>${title}</h1>${link}<p>Zutaten: ${ing}</p></body></html>`
  it('durchsucht beide Websites und nimmt die vollständigere Zutatenliste', async () => {
    const pages: Record<string, string> = {
      'https://www.beispiel.de/': html('Startseite', '', '<a href="/produkt/erdnuss-schoko">Erdnuss Schoko</a>').replace('<p>Zutaten: </p>', ''),
      'https://www.beispiel.de/produkt/erdnuss-schoko': html('Erdnuss Schoko Linsen', 'Zucker, Erdnüsse'),
      'https://www.zweite.com/': html('Startseite', '', '<a href="/products/erdnuss-schoko">Erdnuss Schoko</a>').replace('<p>Zutaten: </p>', ''),
      'https://www.zweite.com/products/erdnuss-schoko': html('Erdnuss Schoko Linsen', 'Zucker, Erdnüsse, Magermilchpulver, Maisstärke, Kakaobutter'),
    }
    const fetchMock = vi.fn(async (u: string) => {
      const body = pages[String(u)]
      return body ? new Response(body, { status: 200, headers: { 'content-type': 'text/html' } }) : new Response('', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    await findProductInfo({ name: 'Erdnuss Schoko Linsen', brand: 'Beispiel', urls: ['https://www.beispiel.de/', 'https://www.zweite.com/'] })
    const called = fetchMock.mock.calls.map((c) => String(c[0]))
    expect(called).toContain('https://www.zweite.com/products/erdnuss-schoko')
    expect(called).toContain('https://www.beispiel.de/produkt/erdnuss-schoko')
  })
})

describe('brandDenials', () => {
  it('findet die Verneinung zur Marke in der FAQ', async () => {
    const { brandDenials } = await import('./product-info')
    const text = ['Sind M&M\'S glutenfrei?', 'Leider kann bei unseren Produkten kein Gluten garantiert werden.', 'Unser Kundenservice hilft gern.'].join('\n')
    expect(brandDenials(text, 'mms')).toEqual(['Leider kann bei unseren Produkten kein Gluten garantiert werden.'])
  })
  it('ignoriert Aussagen ohne Bezug zur Marke', async () => {
    const { brandDenials } = await import('./product-info')
    expect(brandDenials('Andere Marke: kein Gluten garantiert.', 'mms')).toEqual([])
  })
})

describe('brandDenials – echte FAQ von M&M\'S', () => {
  it('erkennt „… lassen sich mögliche Spuren von Gluten … nicht ausschließen“', async () => {
    const { brandDenials } = await import('./product-info')
    const faq = "Enthalten die M&M'S Gluten?\nDie Rezepturen unserer M&M´S sind von der Zutatenkonzeption her glutenfrei, allerdings lassen sich mögliche Spuren von Gluten durch Weizenstärke und Glukose-Gerstensirup nicht ausschließen."
    const r = brandDenials(faq, 'mms')
    expect(r).toHaveLength(1)
    expect(r[0]).toMatch(/Spuren von Gluten.*nicht ausschließen/)
  })
})
