// Vercel Function: sucht Produktinformationen (Zutaten, Gluten-Aussagen) auf der Website des
// Herstellers. Läuft serverlos, weil der Browser fremde Websites wegen CORS nicht lesen darf.
//
//   GET /api/product-info?brand=Bamboo%20Garden&name=Pad%20Thai&barcode=4023900545644&url=https://…
//
// Websuche: Gemini mit Google-Suche (GEMINI_API_KEY, kostenloses Kontingent), sonst Tavily (TAVILY_API_KEY),
// sonst DuckDuckGo (von Vercel aus oft gesperrt). Rangfolge der Treffer: Markenseite → Adresse von der Verpackung
// (oft nur ein Vertriebspartner) → Online-Händler → Supermarkt (z. B. REWE).
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { envMatching, geminiKey } from './_auth.js'

export interface ProductInfoQuery {
  name?: string
  brand?: string
  barcode?: string
  /** Webadressen von der Verpackung */
  urls: string[]
  /** Sicher gelesene Zutatenwörter vom Foto – Seiten mit passender Zutatenliste sind das Produkt */
  hints?: string[]
  /** Seiten, auf denen Admins früher eine richtige Glutenfrei-Aussage bestätigt haben (zuerst ansehen) */
  learned?: string[]
  /** Seiten, deren Aussage ein Admin abgelehnt hat (Aussagen von dort zählen nicht) */
  avoid?: string[]
}

export interface ProductInfoResult {
  found: boolean
  sourceUrl: string | null
  title: string | null
  ingredients: string | null
  /** Sätze der Seite, die Gluten erwähnen („Alle unsere Nudeln sind glutenfrei.“) */
  glutenStatements: string[]
  /** Seite, auf der die Glutenfrei-Aussage steht (kann von der Produktseite abweichen) */
  statementUrl?: string | null
  /** alle gefundenen Aussagen mit der Seite, auf der sie stehen */
  statementSources?: { statement: string; url: string }[]
  allergens: string | null
  /** Produktfoto der Seite (schema.org-Bild oder og:image), absolute https-Adresse */
  imageUrl: string | null
  /** Zweitbeste passende Seite mit Zutaten (andere Adresse) – die App vergleicht beide */
  alternative?: { url: string; title: string | null; ingredients: string } | null
  /** Woher die Angaben stammen: Hersteller-/Markenseite oder (Ersatz) eine Händlerseite */
  source?: 'hersteller' | 'haendler'
  /** false: Produkt nicht nachweislich dasselbe (nur Zutatenwörter passen) oder ähnliche Varianten mit gleichen Gluten-Zutaten */
  exact: boolean
  /** Besuchte Adressen, zur Nachvollziehbarkeit */
  checked: string[]
  message: string
}

interface Ctx {
  deadline: number
  fetches: number
  checked: string[]
}

const USER_AGENT = 'Mozilla/5.0 (compatible; WheatShield/0.1; Produktinformationen fuer Zoeliakie)'
const DEADLINE_MS = 25000
const MAX_FETCHES = 40
const MAX_BYTES = 1_500_000
const ACCEPT_SCORE = 2

// ------------------------------------------------------------------ Sicherheit (SSRF)

/** Private, Loopback- und Link-Local-Adressen dürfen nie abgerufen werden. */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.toLowerCase()
  const dotted = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (dotted) return isPrivateAddress(dotted[1])
  const hex = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
  if (hex) {
    const hi = parseInt(hex[1], 16)
    const lo = parseInt(hex[2], 16)
    return isPrivateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`)
  }
  if (isIP(v) === 4) {
    const [a, b] = v.split('.').map(Number)
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    )
  }
  return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v)
}

async function readLimited(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < maxBytes) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
  }
  await reader.cancel().catch(() => {})
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const c of chunks) {
    bytes.set(c, offset)
    offset += c.length
  }
  const charset = /charset=([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

/** Ruft eine öffentliche Webseite ab: nur http(s), keine internen Adressen, begrenzte Größe/Zeit. */
async function safeFetch(rawUrl: string, ctx: Ctx): Promise<{ url: string; text: string } | null> {
  let url = rawUrl
  for (let hop = 0; hop < 4; hop++) {
    if (ctx.fetches >= MAX_FETCHES || Date.now() > ctx.deadline - 300) return null
    let u: URL
    try {
      u = new URL(url)
    } catch {
      return null
    }
    if (!/^https?:$/.test(u.protocol) || u.username || (u.port && u.port !== '80' && u.port !== '443')) return null
    const host = u.hostname.replace(/^\[|\]$/g, '')
    try {
      const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true })
      if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) return null
    } catch {
      return null
    }
    ctx.fetches++
    ctx.checked.push(u.toString())
    let res: Response
    try {
      res = await fetch(u, {
        redirect: 'manual',
        headers: { 'user-agent': USER_AGENT, 'accept-language': 'de,en;q=0.8', accept: 'text/html,*/*;q=0.5' },
        signal: AbortSignal.timeout(Math.max(500, Math.min(5000, ctx.deadline - Date.now()))),
      })
    } catch {
      return null
    }
    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, u).toString()
      continue
    }
    if (!res.ok || !/text\/|xml/.test(res.headers.get('content-type') ?? '')) return null
    try {
      return { url: u.toString(), text: await readLimited(res, MAX_BYTES) }
    } catch {
      return null
    }
  }
  return null
}

// ------------------------------------------------------------------ Seite auswerten

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü',
  Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', ndash: '–', mdash: '—', shy: '', euro: '€', reg: '®',
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name] ?? m)
}

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/(p|div|li|tr|h[1-6]|section|article|ul|ol|table|dd|dt|dl|td|th)\s*>|<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

const SECTION_END =
  /^(n[äa]hrwert|durchschnittliche|brennwert|nutrition|allergen|aufbewahr|lager|trocken\b|k[üu]hl|haltbar|hergestellt|herkunft|inhalt|zubereitung|kochanweisung|verwendung|hinweis|energie)/i

/** Zutatenliste aus dem Seitentext: Überschrift „Zutaten“ + die folgende Aufzählung. */
export function extractIngredients(text: string): string | null {
  const heading = /(?:^|\n)\s*(?:zutaten|zusammensetzung|ingredients)[^\n:]{0,25}(?::\s*|\n)/gi
  for (const m of text.matchAll(heading)) {
    const rest = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 1500)
    const lines: string[] = []
    for (const line of rest.split('\n')) {
      if (lines.length > 0 && SECTION_END.test(line.trim())) break
      if (line.trim()) lines.push(line.trim())
      if (lines.join(' ').length > 900 || lines.length >= 6) break
    }
    const joined = lines
      .join(' ')
      .replace(/\s+/g, ' ')
      // Überschriften wiederholen sich oft („Zutatenliste Zutaten: …“) und danach folgt anderes Seitenmaterial
      .replace(/^(?:(?:zutatenliste|zutaten|zusammensetzung|ingredients)\s*:?\s*)+/i, '')
      .split(/\s(?=(?:Information|F[üu]llmenge|Gebinde|N[äa]hrwert|Durchschnittliche|Allergen|Brennwert|Aufbewahr|Lagerung|Zubereitung|Kochanweisung)\w*)/i)[0]
      .trim()
    // Echte Zutatenlisten haben mehrere Einträge
    if ((joined.match(/,/g) ?? []).length >= 1 && joined.length >= 12) return joined.slice(0, 900)
    if (/^[\p{L}\s-]{4,40}\.?$/u.test(joined) && lines.length === 1) return joined // z. B. „Reismehl“
  }
  return null
}

export function extractGlutenStatements(text: string): string[] {
  const found: string[] = []
  for (const sentence of text.split(/(?<=[.!?])\s+|\n/)) {
    let s = sentence.trim()
    const at = s.search(/gluten/i)
    if (at < 0) continue
    // Ganze Sätze bis 320 Zeichen bleiben erhalten: Einschränkungen stehen oft am Ende („…, allerdings lassen sich Spuren nicht ausschließen“)
    if (s.length > 320) {
      // Sehr lange oder zusammengeschobene Seitenelemente: nur den Ausschnitt um „Gluten“ behalten
      const from = Math.max(0, at - 60)
      s = s.slice(from, at + 200)
      if (from > 0) s = s.replace(/^\S*\s/, '')
      s = s.replace(/\s\S*$/, '')
    }
    // Beim Kürzen kann „Gluten“ am abgeschnittenen Rand verloren gehen
    if (s.length >= 8 && /gluten/i.test(s) && !found.includes(s)) found.push(s)
  }
  // Aussagen, die in einer längeren enthalten sind, entfallen
  return found.filter((s) => !found.some((o) => o !== s && o.toLowerCase().includes(s.toLowerCase()))).slice(0, 3)
}

/** Aussagen zu Gluten aus Absätzen, die das Produkt nennen (alle Namensteile kommen im Absatz vor). */
export function productGlutenStatements(text: string, tokens: string[]): string[] {
  if (tokens.length === 0) return []
  const lines = text.split('\n')
  const out: string[] = []
  lines.forEach((line, i) => {
    if (!/gluten/i.test(line)) return
    // Kurze Sätze stehen oft in einer eigenen Zeile („Es ist glutenfrei.“): die drei Zeilen davor gehören zum Zusammenhang
    const n = normalize(lines.slice(Math.max(0, i - 3), i + 1).join(' '))
    if (tokens.every((t) => n.includes(t))) out.push(...extractGlutenStatements(line))
  })
  return out
}

/** Aussagen des Herstellers, dass Glutenfreiheit nicht garantiert wird, o. Ä. – eindeutige Verneinungen, nicht bloß „kein“. */
export const DENIAL =
  /(nicht|kein\w*)\s+(?:\w+\s+){0,3}garantier|garantier\w*\s+(?:wir\s+)?nicht|keine\s+garantie|nicht\s+(?:\w+\s+)?glutenfrei|nicht\s+frei\s+von\s+gluten|\benth[aä]lt(?:en)?\s+(?!kein)(?:\w+\s+)?gluten|spuren\s+(?:von\s+)?(?:gluten|weizen|getreide)|kreuzkontamin|nicht\s+aus(?:zu)?schlie/i

/**
 * Verneinende Aussagen zu Gluten aus Absätzen, die die Marke nennen (z. B. FAQ: „… kann kein Gluten garantiert werden“).
 * `brand`: Marke ohne Sonderzeichen („mms“); verglichen wird mit dem ebenso bereinigten Text der Umgebung.
 */
export function brandDenials(text: string, brand: string): string[] {
  if (brand.length < 3) return []
  const lines = text.split('\n')
  const out: string[] = []
  lines.forEach((line, i) => {
    if (!/gluten/i.test(line)) return
    const around = normalize(lines.slice(Math.max(0, i - 3), i + 1).join(' ')).replace(/[^a-z0-9]/g, '')
    if (!around.includes(brand)) return
    // ganze Sätze prüfen (nicht den gekürzten Ausschnitt), damit eine Einschränkung am Satzende nicht verloren geht
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      const st = sentence.replace(/\s+/g, ' ').trim()
      if (/gluten/i.test(st) && DENIAL.test(st) && !/kein\w*\s+gluten\s+(?:enth|verwend|zutat)/i.test(st)) out.push(st.length > 320 ? st.slice(0, 320).replace(/\s\S*$/, '') : st)
    }
  })
  return out
}

export function extractAllergens(text: string): string | null {
  const m = /allergen(?:hinweis|e|information(?:en)?)?[^:\n]{0,30}:\s*([^\n]{3,300})/i.exec(text)
  return m ? m[1].trim() : null
}

interface Page {
  url: string
  title: string
  h1: string
  text: string
  ingredients: string | null
  glutenStatements: string[]
  allergens: string | null
  imageUrl?: string | null
  /** Sprache laut <html lang>, z. B. „de“ */
  lang?: string | null
  links: { href: string; label: string }[]
}

/** Produktfoto: schema.org-Product (image) vor og:image; nur absolute https-Adressen, keine Logos/Icons. */
export function extractImage(pageUrl: string, html: string): string | null {
  const candidates: string[] = []
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (v: unknown): void => {
        if (Array.isArray(v)) return v.forEach(walk)
        if (!v || typeof v !== 'object') return
        const o = v as Record<string, unknown>
        const type = [o['@type']].flat().join(' ')
        if (/Product/i.test(type)) {
          const img = [o.image].flat()[0]
          if (typeof img === 'string') candidates.push(img)
          else if (img && typeof img === 'object' && typeof (img as { url?: unknown }).url === 'string') candidates.push((img as { url: string }).url)
        }
        Object.values(o).forEach(walk)
      }
      walk(JSON.parse(m[1]))
    } catch {
      // kaputtes JSON-LD ignorieren
    }
  }
  const og = /<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["'][^>]*content=["']([^"']+)["']/i.exec(html)
    ?? /<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i.exec(html)
  if (og) candidates.push(og[1])
  for (const c of candidates) {
    try {
      const u = new URL(decodeEntities(c), pageUrl)
      if (u.protocol === 'https:' && !/logo|favicon|icon|sprite|placeholder/i.test(u.pathname)) return u.toString()
    } catch {
      // ungültige Adresse
    }
  }
  return null
}

export function parsePage(url: string, html: string): Page {
  const title = decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').trim()
  const h1 = htmlToText(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? '')
  // Barcodes stehen manchmal nur in den strukturierten Daten (schema.org Product, gtin13)
  const jsonLd = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((m) => m[1])
    .join(' ')
  const text = htmlToText(html) + '\n' + jsonLd
  const links: Page['links'] = []
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const href = new URL(decodeEntities(m[1]), url).toString()
      if (/\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4)(\?|$)/i.test(href)) continue
      links.push({ href, label: htmlToText(m[2]) })
    } catch {
      // ungültiger Link
    }
  }
  const plain = htmlToText(html)
  return {
    url,
    title,
    h1,
    text,
    ingredients: extractIngredients(plain),
    glutenStatements: extractGlutenStatements(plain),
    allergens: extractAllergens(plain),
    imageUrl: extractImage(url, html),
    lang: /<html[^>]*\blang=["']?([a-zA-Z-]+)/i.exec(html)?.[1]?.toLowerCase() ?? null,
    links,
  }
}

// ------------------------------------------------------------------ Relevanz

const STOPWORDS = new Set(['der', 'die', 'das', 'und', 'mit', 'von', 'für', 'the', 'and', 'bio', 'aus', 'ohne'])

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')

// Endungen abschneiden, damit „Reisnudeln“ und „Reisnudel“ zusammenpassen
const stem = (t: string) => (t.length > 5 ? t.replace(/(en|er|n|e|s)$/, '') : t)

/** Bedeutungstragende Wörter (Wortstämme) des Produktnamens ohne die Marke. */
export function nameTokens(name?: string, brand?: string): string[] {
  const brandWords = new Set(normalize(brand ?? '').split(/[^a-z0-9]+/))
  return [
    ...new Set(
      normalize(name ?? '')
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3 && !STOPWORDS.has(t) && !brandWords.has(t))
        .map(stem),
    ),
  ]
}

export function brandSlug(brand?: string): string {
  return normalize((brand ?? '').split(/[,;/]/)[0]).replace(/[^a-z0-9]/g, '')
}

/**
 * Ist die Seite *nachweislich* dieses Produkt? Nur Barcode oder Produktname beweisen das –
 * übereinstimmende Zutatenwörter allein zeigen höchstens ein ähnliches Produkt.
 */
export function isIdentified(page: Page, q: ProductInfoQuery): boolean {
  if (q.barcode && page.text.replace(/\D/g, ' ').includes(q.barcode)) return true
  const tokens = nameTokens(q.name, q.brand)
  if (tokens.length === 0) return false
  const head = normalize(`${page.title} ${page.h1} ${page.url}`)
  return tokens.filter((t) => head.includes(t)).length / tokens.length >= 0.75
}

/** Wie sicher ist, dass die Seite genau dieses Produkt beschreibt? */
/**
 * Seite für einen anderen Markt (englisch, indisch, französisch …)? Rezepturen unterscheiden sich je Land – solche Seiten
 * zählen nie als „dasselbe Produkt“ und verlieren gegen deutschsprachige Seiten.
 */
export function isForeignPage(page: Pick<Page, 'url' | 'lang'>): boolean {
  if (page.lang && !page.lang.startsWith('de')) return true
  let path: string
  try {
    path = new URL(page.url).pathname.toLowerCase()
  } catch {
    return false
  }
  if (/\/de([-_/]|$)/.test(path)) return false
  return /\/(en|fr|it|es|nl|pl|pt|in|us|uk|gb|au|ca|cn|jp)([-_/]|$)/.test(path)
}

export function relevance(page: Page, q: ProductInfoQuery): number {
  let score = isForeignPage(page) ? -1 : 0
  if (q.barcode && page.text.replace(/\D/g, ' ').includes(q.barcode)) score += 3
  const tokens = nameTokens(q.name, q.brand)
  if (tokens.length > 0) {
    const head = normalize(`${page.title} ${page.h1} ${page.url}`)
    const body = normalize(page.text.slice(0, 4000))
    const inHead = tokens.filter((t) => head.includes(t)).length / tokens.length
    const inBody = tokens.filter((t) => body.includes(t)).length / tokens.length
    score += inHead * 2 + inBody * 0.5
  }
  // Stimmen die vom Foto gelesenen Zutatenwörter mit der Zutatenliste der Seite überein, ist es dasselbe Produkt
  const hints = (q.hints ?? []).map(normalize).filter((h) => h.length >= 4)
  if (hints.length >= 3 && page.ingredients) {
    const list = normalize(page.ingredients)
    const ratio = hints.filter((h) => list.includes(h)).length / hints.length
    // Allein anhand der Zutatenwörter zählt nur eine (fast) vollständige Übereinstimmung: Ein ähnliches
    // Produkt (z. B. Haferdrink vs. Hafercreme) teilt die meisten Wörter, aber nicht alle.
    score += ratio >= 0.9 ? 3 : ratio
  }
  const slug = brandSlug(q.brand)
  if (slug && normalize(`${page.title} ${page.text.slice(0, 3000)}`).replace(/[^a-z0-9]/g, '').includes(slug)) score += 0.5
  return score
}

const GLUTEN_WORDS = /weizen|roggen|gerste|hafer|dinkel|kamut|khorasan|emmer|einkorn|triticale|malz|gluten|wheat|rye|barley|\boats?\b|spelt/g

/** Welche glutenrelevanten Zutaten nennt die Liste? (grob, nur zum Vergleichen von Seiten) */
export function glutenSignature(ingredients: string): string {
  return [...new Set(normalize(ingredients).match(GLUTEN_WORDS) ?? [])].sort().join(',')
}

/**
 * Beste passende Seite. Gibt es mehrere gleich gute Treffer mit unterschiedlichen Zutaten
 * (z. B. Haferdrink und Barista), ist das Produkt nicht eindeutig:
 * - unterscheiden sie sich bei den glutenrelevanten Zutaten → nichts übernehmen (falsche Zutaten
 *   wären bei Zöliakie schlimmer als keine),
 * - sonst den besten übernehmen, aber als „nicht exakt“ kennzeichnen.
 */
export function pickBest(
  pages: Page[],
  q: ProductInfoQuery,
): { hit: { page: Page; score: number } | null; ambiguous: boolean; exact: boolean } {
  const ranked = pages
    .map((page) => ({ page, score: relevance(page, q) }))
    .filter((r) => r.page.ingredients && r.score >= ACCEPT_SCORE)
    // Bei ähnlicher Relevanz gewinnt die vollständigere Zutatenliste (eine Seite zeigt oft nur einen Teil)
    .sort((a, b) => (Math.abs(b.score - a.score) >= 0.3 ? b.score - a.score : (b.page.ingredients?.length ?? 0) - (a.page.ingredients?.length ?? 0) || b.score - a.score))
  const first = ranked[0]
  if (!first) return { hit: null, ambiguous: false, exact: true }
  const others = ranked.filter(
    (r) =>
      normalize(r.page.ingredients ?? '') !== normalize(first.page.ingredients ?? '') && first.score - r.score < 0.5,
  )
  if (others.length === 0) return { hit: first, ambiguous: false, exact: isIdentified(first.page, q) }
  const sig = glutenSignature(first.page.ingredients ?? '')
  if (others.some((r) => glutenSignature(r.page.ingredients ?? '') !== sig)) return { hit: null, ambiguous: true, exact: true }
  return { hit: first, ambiguous: false, exact: false }
}

// ------------------------------------------------------------------ Suche

const registrable = (host: string) => host.replace(/^www\./, '')

/**
 * Mögliche Adressen der Hersteller-/Markenseite: Webadressen von Verpackung/E-Mail, dann geratene Domains.
 * Geraten wird aus der Marke und aus den ersten Wörtern des Produktnamens: Bei Importeuren oder Handelsmarken
 * steht als „Hersteller“ die Firma (Importhaus Wilms), die Marke („Wan Kwai“) hat aber eine eigene Seite (wankwai.de).
 */
export function candidateSites(q: ProductInfoQuery): string[] {
  const out = [...q.urls]
  const words = normalize(q.name ?? '').split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOPWORDS.has(w))
  const slugs = [
    brandSlug(q.brand),
    words.slice(0, 2).join(''),
    words[0] && words[0].length >= 5 ? words[0] : '',
  ].filter((s, i, all) => s.length >= 4 && all.indexOf(s) === i)
  for (const slug of slugs) for (const tld of ['de', 'com']) out.push(`https://${slug}.${tld}/`, `https://www.${slug}.${tld}/`)
  return [...new Set(out)].slice(0, 10)
}

/** Seiten, die keine Händler sind und nie Produktdaten liefern. */
const NOT_RETAILER = /facebook|instagram|youtube|pinterest|linkedin|xing|twitter|tiktok|wikipedia|amazon\.|ebay\.|reddit|gutefrage/i

function resultLinks(html: string): string[] {
  const urls: string[] = []
  const add = (href: string) => {
    try {
      const u = new URL(decodeEntities(href), 'https://duckduckgo.com')
      const target = u.searchParams.get('uddg') ?? u.toString()
      if (/^https?:/.test(target) && !/duckduckgo\.com/.test(target) && !urls.includes(target)) urls.push(target)
    } catch {
      // ungültiger Treffer
    }
  }
  for (const a of html.matchAll(/<a\s[^>]*class=["'][^"']*result(?:__a|-link)[^"']*["'][^>]*>/g)) {
    const href = /href=["']([^"']+)["']/.exec(a[0])?.[1]
    if (href) add(href)
  }
  return urls
}

/** Websuche über DuckDuckGo (ohne API-Schlüssel); von Vercel aus oft gesperrt, daher nur Notlösung. */
async function duckDuckGo(query: string, ctx: Ctx): Promise<string[]> {
  for (const endpoint of ['https://html.duckduckgo.com/html/', 'https://lite.duckduckgo.com/lite/']) {
    const res = await safeFetch(`${endpoint}?q=${encodeURIComponent(query)}`, ctx)
    const urls = res ? resultLinks(res.text) : []
    if (urls.length > 0) return urls
  }
  return []
}

const timeLeft = (ctx: Ctx, max: number) => Math.max(1000, Math.min(max, ctx.deadline - Date.now() - 4000))

/** Google-Grounding liefert Umleitungsadressen; die eigentliche Seite steht im Location-Header. */
async function resolveRedirect(uri: string): Promise<string | null> {
  if (!/grounding-api-redirect|vertexaisearch/.test(uri)) return uri
  const res = await fetch(uri, { redirect: 'manual', signal: AbortSignal.timeout(4000) }).catch(() => null)
  const location = res?.headers.get('location')
  return location && /^https?:\/\//.test(location) ? location : null
}

/** Websuche über Gemini mit Google-Suche: Produktseiten mit Zutatenliste, Markenseite bevorzugt. */
export async function geminiSearch(query: string, ctx: Ctx, apiKey = geminiKey()): Promise<string[]> {
  if (!apiKey) return []
  const prompt =
    `Finde Webseiten mit der Zutatenliste dieses Lebensmittels: "${query}". ` +
    'Bevorzuge die offizielle Seite der Marke bzw. des Herstellers, danach Online-Shops und Supermärkte (z. B. REWE). ' +
    'Antworte nur mit den vollständigen Adressen (URLs) der Produktseiten, eine pro Zeile, die beste zuerst.'
  const models = [process.env.GEMINI_SEARCH_MODEL, 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].filter((m): m is string => Boolean(m))
  for (const model of [...new Set(models)]) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0 } }),
      signal: AbortSignal.timeout(timeLeft(ctx, 15000)),
    }).catch(() => null)
    if (!res?.ok) {
      console.error(`Gemini-Suche ${model}: ${res?.status ?? 'keine Antwort'}`)
      continue
    }
    const data = (await res.json().catch(() => null)) as {
      candidates?: { content?: { parts?: { text?: string }[] }; groundingMetadata?: { groundingChunks?: { web?: { uri?: string } }[] } }[]
    } | null
    const candidate = data?.candidates?.[0]
    const text = candidate?.content?.parts?.map((p) => p.text ?? '').join('\n') ?? ''
    const grounded = await Promise.all(
      (candidate?.groundingMetadata?.groundingChunks ?? [])
        .map((c) => c.web?.uri)
        .filter((u): u is string => Boolean(u))
        .slice(0, 8)
        .map(resolveRedirect),
    )
    const named = [...text.matchAll(/https?:\/\/[^\s)"'<>\]]+/g)].map((m) => m[0].replace(/[.,;]+$/, ''))
    const urls = [...new Set([...grounded.filter((u): u is string => Boolean(u)), ...named])].filter((u) => !/vertexaisearch|google\./.test(u))
    ctx.checked.push(`gemini-suche:${model}`)
    if (urls.length > 0) return urls
  }
  return []
}

/** Websuche über Tavily (TAVILY_API_KEY, kostenloses Monatskontingent). */
async function tavilySearch(query: string, ctx: Ctx): Promise<string[]> {
  const apiKey = envMatching(/^tavily(_api)?_key$/i)
  if (!apiKey) return []
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ api_key: apiKey, query, max_results: 8, search_depth: 'basic' }),
    signal: AbortSignal.timeout(timeLeft(ctx, 8000)),
  }).catch(() => null)
  if (!res?.ok) return []
  const data = (await res.json().catch(() => null)) as { results?: { url?: string }[] } | null
  ctx.checked.push('tavily-suche')
  return (data?.results ?? []).map((r) => r.url).filter((u): u is string => Boolean(u))
}

/** Websuche mit dem ersten Anbieter, der Treffer liefert. */
async function webSearch(query: string, ctx: Ctx): Promise<string[]> {
  for (const search of [() => geminiSearch(query, ctx), () => tavilySearch(`${query} Zutaten`, ctx), () => duckDuckGo(`${query} Zutaten`, ctx)]) {
    const urls = await search().catch(() => [])
    if (urls.length > 0) return urls
  }
  return []
}

const GROCERS = /(^|\.)(rewe|edeka|edeka24|kaufland|lidl|aldi|aldi-nord|aldi-sued|netto-online|penny|globus|real|norma-online|famila|marktkauf|tegut|bringmeister|knuspr|flink|picnic|spar|billa|hofer|migros|coop)\./i

export type HitKind = 'marke' | 'verpackung' | 'haendler' | 'supermarkt'
const HIT_ORDER: Record<HitKind, number> = { marke: 0, verpackung: 1, haendler: 2, supermarkt: 3 }

/**
 * Einordnung eines Suchtreffers: Steckt die Marke oder der Produktname in der Domain, ist es (wahrscheinlich) die
 * Markenseite. Adressen von der Verpackung sind oft nur Vertriebspartner. Unbrauchbare Seiten (soziale Netzwerke,
 * Marktplätze) fallen heraus (`null`).
 */
export function classifyHit(url: string, q: ProductInfoQuery): HitKind | null {
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
  if (NOT_RETAILER.test(host)) return null
  const label = registrable(host).split('.').slice(0, -1).join('').replace(/[^a-z0-9]/g, '')
  const words = normalize(q.name ?? '').split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOPWORDS.has(w))
  const slugs = [brandSlug(q.brand), words.slice(0, 2).join(''), ...words.filter((w) => w.length >= 5)].filter((x) => x.length >= 4)
  if (slugs.some((x) => label.includes(x))) return 'marke'
  if (q.urls.some((u) => {
    try {
      return registrable(new URL(u).hostname) === registrable(host)
    } catch {
      return false
    }
  })) return 'verpackung'
  return GROCERS.test(host) ? 'supermarkt' : 'haendler'
}

/** Treffer nach Rangfolge sortieren (stabile Reihenfolge innerhalb einer Gruppe). */
export function rankHits(urls: string[], q: ProductInfoQuery): { url: string; kind: HitKind }[] {
  return urls
    .map((url) => ({ url, kind: classifyHit(url, q) }))
    .filter((h): h is { url: string; kind: HitKind } => h.kind !== null)
    .sort((a, b) => HIT_ORDER[a.kind] - HIT_ORDER[b.kind] || Number(isForeignPage({ url: a.url })) - Number(isForeignPage({ url: b.url })))
}

export async function findProductInfo(q: ProductInfoQuery): Promise<ProductInfoResult> {
  const ctx: Ctx = { deadline: Date.now() + DEADLINE_MS, fetches: 0, checked: [] }
  const tokens = nameTokens(q.name, q.brand)
  const canMatch = Boolean(q.barcode) || tokens.length > 0 || (q.hints?.length ?? 0) >= 3
  const seen = new Set<string>()
  const pages: Page[] = []

  const visit = async (url: string): Promise<Page | null> => {
    if (seen.has(url)) return null
    seen.add(url)
    const res = await safeFetch(url, ctx)
    if (!res) return null
    const page = parsePage(res.url, res.text)
    pages.push(page)
    return page
  }
  const best = () => pickBest(pages, q).hit
  // Alle Websites von der Packung werden durchsucht: erst wenn jede Domain eine passende Seite mit Zutaten geliefert hat (oder das
  // Zeitbudget zu Ende ist), endet die Suche. Sonst bliebe eine zweite Seite (z. B. mms.com neben mars.de) ungeprüft.
  const packDomains = [
    ...new Set(
      q.urls
        .filter((u) => !/openfoodfacts|openbeautyfacts|openproductsfacts/i.test(u))
        .map((u) => {
          try {
            return registrable(new URL(u).hostname)
          } catch {
            return ''
          }
        })
        .filter(Boolean),
    ),
  ]
  const covers = (d: string) => pages.some((pg) => registrable(new URL(pg.url).hostname) === d && pg.ingredients && relevance(pg, q) >= ACCEPT_SCORE)
  const covered = () => Boolean(best()) && packDomains.every(covers)
  const build = (): ProductInfoResult => {
    const picked = pickBest(pages, q)
    const { hit, ambiguous } = picked
    // Seiten für andere Länder: nur Notlösung, nie „exakt“ (dann hat die Verpackung Vorrang)
    const exact = picked.exact && !(hit && isForeignPage(hit.page))
    if (hit) {
      // Zweite Seite zum Vergleich: ebenfalls eindeutig dieses Produkt, aber eine andere Website
      const second = pages
        .filter((p) => p.ingredients && p !== hit.page && registrable(new URL(p.url).hostname) !== registrable(new URL(hit.page.url).hostname))
        .map((page) => ({ page, score: relevance(page, q) }))
        .filter((r) => r.score >= ACCEPT_SCORE && isIdentified(r.page, q))
        .sort((a, b) => b.score - a.score)[0]
      return {
        found: true,
        sourceUrl: hit.page.url,
        title: hit.page.h1 || hit.page.title || null,
        ingredients: hit.page.ingredients,
        glutenStatements: hit.page.glutenStatements,
        allergens: hit.page.allergens,
        imageUrl: hit.page.imageUrl ?? null,
        alternative: second ? { url: second.page.url, title: second.page.h1 || second.page.title || null, ingredients: second.page.ingredients! } : null,
        source: 'hersteller',
        exact,
        checked: ctx.checked,
        message: exact
          ? 'Zutaten auf der Hersteller-Website gefunden.'
          : 'Passende Zutaten gefunden, aber das Produkt ist nicht eindeutig bestimmt – bitte mit der Packung vergleichen.',
      }
    }
    return {
      found: false,
      sourceUrl: null,
      title: null,
      ingredients: null,
      glutenStatements: [],
      allergens: null,
      imageUrl: null,
      exact: true,
      checked: ctx.checked,
      message: ambiguous
        ? 'Mehrere ähnliche Produkte gefunden – bitte den Produktnamen eintragen und erneut prüfen.'
        : canMatch
          ? 'Auf der Hersteller-Website wurde keine passende Zutatenliste gefunden.'
          : 'Zum Suchen fehlen Produktname oder Barcode.',
    }
  }
  /**
   * Die Produktseite nennt „glutenfrei“ oft nicht – dafür aber eine „Über uns“-, FAQ- oder Produktübersicht-Seite der
   * Marke („Mondamin Feine Speisestärke … Es ist glutenfrei.“). Aussagen zählen nur aus Absätzen, die das Produkt nennen.
   */
  const siteStatements = async (r: ProductInfoResult): Promise<{ statement: string; url: string }[]> => {
    // Alle Websites des Herstellers: die gefundene Seite und jede Website von der Packung (z. B. mars.de und mms.com)
    const roots = new Map<string, string>() // registrierbare Domain → Ursprung
    for (const u of [r.sourceUrl, ...q.urls]) {
      if (!u || /openfoodfacts|openbeautyfacts|openproductsfacts/i.test(u)) continue
      try {
        const url = new URL(u)
        roots.set(registrable(url.hostname), url.origin)
      } catch {
        // ungültige Adresse
      }
    }
    if (roots.size === 0) return []
    const siteOf = (u: string) => {
      try {
        return registrable(new URL(u).hostname)
      } catch {
        return ''
      }
    }
    const sameSite = (u: string) => roots.has(siteOf(u))
    const interesting = /[uü]ber|about|faq|h[äa]ufig|fragen|produkte|allergen|ern[äa]hrung|unverträglich|glutenfrei|inhaltsstoffe|zutaten|qualit/i
    const toVisit: string[] = []
    for (const [domain, origin] of roots) {
      const home = pages.find((pg) => siteOf(pg.url) === domain)
      const related = pages
        .filter((pg) => siteOf(pg.url) === domain)
        .flatMap((pg) => pg.links)
        .filter((l) => sameSite(l.href) && interesting.test(`${l.label} ${new URL(l.href).pathname}`))
        .map((l) => l.href.split('#')[0])
      // Häufige Adressen der FAQ-Seite (deutsch zuerst), falls kein Link gefunden wurde
      const faqGuess = ['/de-de/faq', '/de/faq', '/faq', '/faqs', '/haeufige-fragen', '/de-de/haeufige-fragen'].map((x) => `${origin}${x}`)
      const learned = (q.learned ?? []).filter((u) => siteOf(u) === domain)
      toVisit.push(...learned, `${origin}/`, ...related.slice(0, 5), ...(related.some((u) => /faq|fragen/i.test(u)) ? [] : faqGuess.slice(0, 3)))
      void home
    }
    for (const u of [...new Set(toVisit)].slice(0, 14)) await visit(u)
    const avoid = new Set((q.avoid ?? []).map((u) => u.split('#')[0]))
    const brand = brandSlug(q.brand)
    const out: { statement: string; url: string }[] = []
    for (const pg of pages.filter((x) => sameSite(x.url) && !avoid.has(x.url.split('#')[0]))) {
      // Aussagen zum Produkt (Name) und – für Verneinungen – auch zur Marke („M&M'S“ → „mms“)
      for (const statement of [...productGlutenStatements(pg.text, tokens), ...brandDenials(pg.text, brand)])
        if (!out.some((o) => o.statement === statement)) out.push({ statement, url: pg.url })
    }
    return out.slice(0, 4)
  }
  const done = async (): Promise<ProductInfoResult> => {
    const r = build()
    // Auch wenn die Produktseite schon etwas nennt: FAQ-Seiten können einschränken („Gluten kann nicht garantiert werden“)
    if (tokens.length === 0 && !brandSlug(q.brand)) return r
    if (Date.now() > ctx.deadline - 4000) return r
    const found = await siteStatements(r).catch(() => [])
    if (found.length === 0) return r
    return { ...r, glutenStatements: [...new Set([...r.glutenStatements, ...found.map((f) => f.statement)])], statementUrl: found[0].url, statementSources: found }
  }
  if (!canMatch) return done()

  // 0) Websuche nach Marke + Produkt – findet Marken-, Händler- und Supermarktseiten
  const distinctive = [...(q.hints ?? [])].sort((a, b) => b.length - a.length).slice(0, 3)
  const query = [q.brand?.split(',')[0], q.name ?? distinctive.join(' ')].filter(Boolean).join(' ') || q.barcode || ''
  const hits = query ? rankHits(await webSearch(query, ctx), q) : []
  const brandHits = hits.filter((h) => h.kind === 'marke' || h.kind === 'verpackung').map((h) => h.url).slice(0, 4)

  // 1) Markenseiten aus der Suche zuerst, dann bekannte Adressen (Verpackung, geratene Domains)
  const sites = candidateSites(q)
  await Promise.all([...brandHits, ...sites].map(visit))
  if (covered()) return done()

  // 2) Von dort auf passende Produktseiten weiterklicken
  const linkScore = (l: { href: string; label: string }) => {
    const hay = normalize(`${l.label} ${decodeURIComponent(l.href)}`)
    return tokens.filter((t) => hay.includes(t)).length + (/produkt|product/.test(hay) ? 0.2 : 0)
  }
  // Je Website (Domain) die besten Links verfolgen, damit auch die zweite Website von der Packung drankommt
  const followLinks = (domain?: string) =>
    pages
      .filter((p) => !domain || registrable(new URL(p.url).hostname) === domain)
      .flatMap((p) =>
        p.links
          .filter((l) => registrable(new URL(l.href).hostname) === registrable(new URL(p.url).hostname))
          .map((l) => ({ ...l, score: linkScore(l) })),
      )
      .filter((l) => l.score >= 1)
      .sort((a, b) => b.score - a.score)
  const domainsToFollow = packDomains.length ? packDomains.filter((d) => !covers(d)) : [undefined]
  for (const d of domainsToFollow.length ? domainsToFollow : [undefined]) {
    await Promise.all([...new Set(followLinks(d).map((l) => l.href))].slice(0, 3).map(visit))
  }
  if (covered()) return done()

  // 2b) Produktübersichten durchblättern (Kategorie → Produktseiten) und anhand von Barcode bzw.
  // Zutatenwörtern vom Foto vergleichen. Funktioniert ohne Websuche und ohne bekannten Produktnamen.
  if (q.barcode || (q.hints?.length ?? 0) >= 3 || tokens.length > 0) {
    const sameSite = (p: Page) =>
      p.links.filter((l) => registrable(new URL(l.href).hostname) === registrable(new URL(p.url).hostname))
    // Bereiche ohne Produktdaten ausklammern, damit das Abrufbudget für Produktseiten reicht
    const NOT_PRODUCTS = /sustainab|climate|nachhaltig|about|who|career|job|press|legal|datenschutz|privacy|impressum|kontakt|contact|faq|news|blog|recipe|rezept|store|login|cart|warenkorb/i
    // Links, deren Text oder Adresse Wörter des Produktnamens enthalten, kommen zuerst
    const nameHits = new Map<string, number>()
    const productLinks = (domain?: string) =>
      [
        ...new Set(
          pages
            .filter((p) => !domain || registrable(new URL(p.url).hostname) === domain)
            .flatMap(sameSite)
            .filter((l) => {
              const path = new URL(l.href).pathname
              return /produkt|product|sortiment|collection/i.test(path) && !NOT_PRODUCTS.test(path)
            })
            .map((l) => {
              const href = l.href.split('#')[0]
              const hay = normalize(`${l.label} ${decodeURIComponent(href)}`)
              nameHits.set(href, Math.max(nameHits.get(href) ?? 0, tokens.filter((t) => hay.includes(t)).length))
              return href
            }),
        ),
      ].filter((h) => !seen.has(h))
    const byName = (a: string, b: string) => (nameHits.get(b) ?? 0) - (nameHits.get(a) ?? 0)
    const depth = (h: string) => new URL(h).pathname.split('/').filter(Boolean).length
    // Deutsche Seiten zuerst: Die englische Variante nennt die Zutaten oft anders und wird nicht erkannt.
    const german = (h: string) => {
      const u = new URL(h)
      return /^\/de([-_/]|$)/i.test(u.pathname) || u.hostname.endsWith('.de') ? 0 : 1
    }
    // In kleinen Gruppen abrufen, um die Hersteller-Seite nicht zu überlasten
    const visitAll = async (urls: string[], done = () => Boolean(best()), concurrency = 6) => {
      for (let i = 0; i < urls.length && !done(); i += concurrency) await Promise.all(urls.slice(i, i + concurrency).map(visit))
    }
    // erst Übersichten (flach), dann die darin verlinkten Produktseiten (tief) – je Website von der Packung
    const targets = packDomains.length ? packDomains : [undefined]
    for (const d of targets) {
      const stop = () => (d ? covers(d) : Boolean(best()))
      if (stop()) continue
      await visitAll(productLinks(d).sort((a, b) => byName(a, b) || german(a) - german(b) || depth(a) - depth(b)).slice(0, 4), stop)
      if (!stop()) await visitAll(productLinks(d).sort((a, b) => byName(a, b) || german(a) - german(b) || depth(b) - depth(a)).slice(0, 24), stop)
    }
    if (covered()) return done()
  }

  // 3) Suche auf der Hersteller-Seite
  const hosts = [...new Set(pages.map((p) => new URL(p.url).origin))].slice(0, 1)
  for (const origin of hosts) {
    if (query) await visit(`${origin}/?s=${encodeURIComponent(query)}`)
  }
  if (best()) return done()
  const manufacturerHits = brandHits

  // 4) Ersatz: Händlerseiten, die das Produkt anbieten (nur wenn Name oder Barcode die Seite eindeutig zuordnen)
  // erst Online-Händler, dann Supermärkte (z. B. REWE)
  await Promise.all(hits.filter((h) => h.kind === 'haendler').slice(0, 4).map((h) => visit(h.url)))
  if (!best()) await Promise.all(hits.filter((h) => h.kind === 'supermarkt').slice(0, 3).map((h) => visit(h.url)))
  const retailer = best()
  if (retailer) {
    const manufacturerHosts = new Set([...sites, ...manufacturerHits].map((u) => registrable(new URL(u).hostname)))
    const fromRetailer = !manufacturerHosts.has(registrable(new URL(retailer.page.url).hostname))
    const result = await done()
    if (fromRetailer)
      return {
        ...result,
        source: 'haendler',
        message: `Zutaten auf der Händlerseite ${registrable(new URL(retailer.page.url).hostname)} gefunden (Hersteller-Seite ohne Zutaten) – bitte mit der Packung vergleichen.`,
      }
    return result
  }
  return done()
}

// ------------------------------------------------------------------ HTTP

const clean = (v: string | null, max = 120) => (v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) || undefined

export default {
  async fetch(request: Request): Promise<Response> {
    const params = new URL(request.url).searchParams
    const query: ProductInfoQuery = {
      name: clean(params.get('name')),
      brand: clean(params.get('brand')),
      barcode: clean(params.get('barcode'), 14)?.replace(/\D/g, '') || undefined,
      urls: params
        .getAll('url')
        .map((u) => clean(u, 300))
        .filter((u): u is string => Boolean(u))
        .slice(0, 6),
      hints: params
        .getAll('hint')
        .map((h) => clean(h, 30))
        .filter((h): h is string => Boolean(h))
        .slice(0, 12),
    }
    query.learned = params.getAll('learned').map((u) => clean(u, 300)).filter((u): u is string => Boolean(u)).slice(0, 4)
    query.avoid = params.getAll('avoid').map((u) => clean(u, 300)).filter((u): u is string => Boolean(u)).slice(0, 6)
    const result = await findProductInfo(query)
    return Response.json(result, {
      headers: { 'cache-control': result.found ? 'public, s-maxage=86400' : 'no-store' },
    })
  },
}
