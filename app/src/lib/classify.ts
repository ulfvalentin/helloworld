import type { GlutenStatus } from '../types'
import { splitSourceLines } from './labelText'

/** Herstellerbestätigungen gelten so viele Monate. */
export const CONFIRMATION_VALID_MONTHS = 6

export interface ClassificationInput {
  /** Zutatenliste (aus OCR oder Datenbank) */
  ingredientsText?: string | null
  /** Restlicher Verpackungstext (Vorderseite, Hinweise, Logos als Text) */
  labelText?: string | null
  /** Zertifizierungslogo wurde (manuell) bestätigt */
  certifiedLabel?: boolean
  /** `approved_at: null` = wartet auf Freigabe durch einen Admin (zählt noch nicht als Bestätigung) */
  confirmations?: { confirmed_at: string; confirms_gluten_free: boolean; approved_at?: string | null; note?: string | null; contact?: string | null; contact_name?: string | null; contact_email?: string | null; contact_domain?: string | null }[]
  /**
   * Freigegebene Hersteller-Regel „Spuren werden immer ausgewiesen“: Ohne glutenhaltige Zutaten und ohne
   * Spurenhinweis gilt das Produkt dann als „Sicher glutenfrei lt. Hersteller“.
   */
  manufacturerRule?: { manufacturer: string; quote?: string | null; source_url?: string | null } | null
  /** Website des Produkts (Fundstelle, wenn eine Website-Aussage keine Adresse in der Notiz hat) */
  sourceUrl?: string | null
  /**
   * Freigegebene Aussage des Herstellers für sein ganzes Sortiment („alle Produkte glutenfrei“).
   * Zählt wie eine Herstellerbestätigung (6 Monate ab `confirmed_at`); eine Absage zu diesem Produkt geht vor.
   */
  manufacturerRange?: { manufacturer: string; quote?: string | null; confirmed_at: string; /** Produktreihe, falls nicht das ganze Sortiment */ scope?: string | null; source_url?: string | null } | null
  /** Das Produkt steht auf der Ausnahmeliste einer Sortiment-Regel des Herstellers (dort ausdrücklich nicht zugesichert) */
  manufacturerExclusion?: { manufacturer: string; term: string; quote?: string | null; group?: boolean } | null
  /** Tag der letzten Prüfung (YYYY-MM-DD): Beginn der 6 Monate für Logo (1b) und automatische Funde (1c, 1d) */
  checkedAt?: string | null
  /** Freigabe durch einen Admin (1c, 1d): `null` = steht aus, fehlt = Datenbank ohne Freigabe-Spalte (gilt als freigegeben) */
  releasedAt?: string | null
  /**
   * false: Die Zutatenliste wurde unsicher gelesen. „Keine glutenhaltigen Zutaten“ ist dann nicht
   * belastbar und wird zu „Unbekannt“. Gefundene Gluten-Wörter und Spurenhinweise zählen weiterhin.
   */
  ingredientsReliable?: boolean
  now?: Date
}

/** Ein gefundenes Gluten-Wort, so wie es im Text steht („Weizenmehl“), samt Getreide („Weizen“). */
export interface GlutenFinding {
  word: string
  cereal: string
  /** Wo es steht: Zutatenliste, restlicher Verpackungstext, eine weitere Quelle oder die externe Datenbank */
  where: 'zutaten' | 'verpackung' | 'quelle' | 'datenbank'
  /** Bei `where: 'quelle'`: Name der Quelle („Hersteller-Website“) */
  source?: string
}

/** Ein Schritt der Begründung, ggf. mit den gefundenen Wörtern. */
export interface ExplanationItem {
  text: string
  words?: { word: string; cereal: string }[]
}

export interface Classification {
  status: GlutenStatus
  /** Begründung als Text (wird mit der Einstufung gespeichert) */
  reasons: string[]
  /** Dieselbe Begründung strukturiert, mit den gefundenen Wörtern zum Hervorheben */
  explanation: ExplanationItem[]
  glutenFindings: GlutenFinding[]
  glutenSources: string[]
  traces: string[]
  /** Bis wann die jüngste positive Herstellerbestätigung gilt (ISO-Datum) */
  confirmationValidUntil: string | null
  /** „Neues Produkt, Überprüfung ausstehend“: Stufe 1c/1d wartet auf die Freigabe durch einen Admin */
  pendingRelease?: boolean
}

// Glutenhaltige Getreide und Erzeugnisse (EU-LMIV Anhang II Nr. 1), deutsch + englisch.
// Deutsche Komposita ("Vollkornweizenmehl") verbieten Wortgrenzen, deshalb Lookbehinds
// nur dort, wo es gluten­freie Verwechslungen gibt (Buchweizen).
const GLUTEN_PATTERNS: { label: string; re: RegExp }[] = [
  { label: 'Weizen', re: /(?<!buch)weizen/g },
  { label: 'Roggen', re: /roggen/g },
  { label: 'Gerste', re: /gerste/g },
  { label: 'Hafer', re: /hafer/g },
  { label: 'Dinkel', re: /dinkel/g },
  { label: 'Grünkern', re: /gr(ü|ue)nkern/g },
  { label: 'Kamut/Khorasan', re: /kamut|khorasan/g },
  { label: 'Emmer', re: /(?<![a-zäöüß])emmer/g },
  { label: 'Einkorn', re: /einkorn/g },
  { label: 'Triticale', re: /triticale/g },
  { label: 'Malz', re: /malz/g },
  { label: 'Bulgur', re: /bulgur/g },
  { label: 'Couscous', re: /couscous|kuskus/g },
  { label: 'Seitan', re: /seitan/g },
  { label: 'Paniermehl', re: /paniermehl|semmelbr(ö|oe)sel/g },
  { label: 'Gluten', re: /gluten(?![\s-]*(frei|free))/g },
  { label: 'Weizen (wheat)', re: /(?<!buck)wheat/g },
  { label: 'Roggen (rye)', re: /\brye\b/g },
  { label: 'Gerste (barley)', re: /barley/g },
  { label: 'Hafer (oats)', re: /\boats?\b/g },
  { label: 'Dinkel (spelt)', re: /\bspelt\b/g },
  { label: 'Malz (malt)', re: /\bmalt\b/g },
]

// Erzeugnisse aus Glutengetreide, die laut LMIV ausdrücklich nicht als glutenhaltig gelten.
const EXEMPT_CONTEXT = /gluk?cose?sirup|glukose|glucose|maltodextrin|dextrose|destillat|alkohol|ethanol|getreidebrand/

// Negationen direkt vor dem Treffer ("ohne Weizen", "frei von Gluten").
const NEGATION_BEFORE = /(ohne|frei von|free from|no|kein|keine|keinen)\s*$/

const GLUTEN_FREE_CLAIM = /gluten[\s-]*frei|gluten[\s-]*free|ohne gluten|sans gluten|senza glutine/

// Hinweise auf Zertifizierung, die sich als Text auf der Packung finden.
// AOECS-Lizenznummer der durchgestrichenen Ähre: z. B. "DE-020-012", "AT-123-001".
const CERTIFICATION_TEXT =
  /crossed grain|durchgestrichene [äa]hre|aoecs|dzg|zertifiziert glutenfrei|certified gluten[\s-]*free|\b[a-z]{2}-\d{3}-\d{3}\b/

// Spuren- und Kreuzkontaminationshinweise. Gruppe 1 enthält jeweils den relevanten Inhalt.
const TRACE_PATTERNS: RegExp[] = [
  /(?:(?:kann|k[öo]nnen|k[öo]nnte|enth[äa]lt m[öo]glicherweise)\s+(?:\S+\s+){0,2}?)?spuren(?: von)?([^.]*?)(?:enthalten|\.|n[äa]hrwert|$)/g,
  /may contain(?: traces of)?([^.]*?)(?:\.|$)/g,
  /((?:in einem|im selben|im gleichen) betrieb[^.]*?verarbeitet|auf (?:anlagen|einer anlage)[^.]*?(?:verarbeitet|hergestellt))/g,
]

export function normalizeText(text: string | null | undefined): string {
  if (!text) return ''
  return text
    .toLowerCase()
    .replace(/(\w)-\s*\n\s*(\w)/g, '$1$2') // Silbentrennung am Zeilenende
    .replace(/[\s ]+/g, ' ')
    .trim()
}

/** Die einzelne Zutat (zwischen Kommas/Semikolons) an Position `pos`. */
function ingredientAt(text: string, pos: number): string {
  const start = Math.max(text.lastIndexOf(',', pos), text.lastIndexOf(';', pos)) + 1
  const ends = [text.indexOf(',', pos), text.indexOf(';', pos)].filter((i) => i >= 0)
  return text.slice(start, ends.length ? Math.min(...ends) : text.length)
}

export interface GlutenMatch {
  /** Wort wie im Text, erster Buchstabe groß: „Vollkornweizenmehl“ */
  word: string
  /** Getreide: „Weizen“ */
  cereal: string
}

/** Das ganze Wort um einen Treffer herum („vollkornweizenmehl“ statt nur „weizen“). */
function wordAround(text: string, start: number, end: number): string {
  let s = start
  let e = end
  while (s > 0 && /\p{L}/u.test(text[s - 1])) s--
  while (e < text.length && /\p{L}/u.test(text[e])) e++
  const word = text.slice(s, e)
  return word.charAt(0).toUpperCase() + word.slice(1)
}

/** Findet glutenhaltige Wörter in einem (normalisierten) Text, mit dem Wort, wie es dort steht. */
export function findGlutenMatches(text: string): GlutenMatch[] {
  const byWord = new Map<string, GlutenMatch>()
  for (const { label, re } of GLUTEN_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const start = m.index ?? 0
      const before = text.slice(Math.max(0, start - 25), start)
      if (NEGATION_BEFORE.test(before)) continue
      if (EXEMPT_CONTEXT.test(ingredientAt(text, start))) continue
      // "glutenfreier Hafer", "Weizenstärke (glutenfrei)"
      if (/gluten[\s-]*frei[\wäöüß]*\s*$/.test(before)) continue
      if (/^[\wäöüß]*\s*\(?\s*gluten[\s-]*frei/.test(text.slice(start + m[0].length, start + m[0].length + 20)))
        continue
      const word = wordAround(text, start, start + m[0].length)
      const known = byWord.get(word.toLowerCase())
      if (!known) byWord.set(word.toLowerCase(), { word, cereal: label })
      else if (!known.cereal.split(', ').includes(label)) known.cereal += `, ${label}`
    }
  }
  return [...byWord.values()]
}

/** Findet glutenhaltige Zutaten in einem Text (nur die Getreide-Namen). */
export function findGlutenSources(text: string): string[] {
  return [...new Set(findGlutenMatches(text).flatMap((m) => m.cereal.split(', ')))]
}

/** Liefert die Texte aller Spurenhinweise ("Kann Spuren von ... enthalten"). */
export function findTraceStatements(text: string): { statements: string[]; rest: string } {
  const statements: string[] = []
  let rest = text
  for (const re of TRACE_PATTERNS) {
    rest = rest.replace(re, (_full, content: string) => {
      const segment = content.replace(/^[\s:,]+|[\s,]+$/g, '')
      if (segment && !statements.includes(segment)) statements.push(segment)
      return ' '
    })
  }
  return { statements, rest }
}

function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime())
  d.setUTCMonth(d.getUTCMonth() + months)
  return d
}

function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function classify(input: ClassificationInput): Classification {
  const now = input.now ?? new Date()
  const ingredients = normalizeText(input.ingredientsText)
  // „Quelle …: Zutaten“-Zeilen enthalten die Zutaten weiterer Quellen. Sie entscheiden nichts, zeigen aber
  // Widersprüche zur gewählten Zutatenliste.
  const { sources: otherSources, rest: labelRest } = splitSourceLines(input.labelText)
  const label = normalizeText(labelRest)
  const text = [ingredients, label].filter(Boolean).join(' . ')
  const reasons: string[] = []
  const explanation: ExplanationItem[] = []
  /** Begründung hinzufügen; gefundene Wörter erscheinen im Text (gespeichert) und strukturiert (zum Hervorheben). */
  const add = (text: string, words?: GlutenMatch[]) => {
    explanation.push({ text, words })
    reasons.push(words?.length ? `${text} ${words.map((w) => `„${w.word}“`).join(', ')}` : text)
  }

  // --- Herstellerbestätigung (1a), Zertifizierungslogo (1b): 6 Monate gültig ---
  // Freigaben durch Admins gibt es nur bei 1c und 1d (Produkt-Freigabe). Absagen gelten sofort.
  const confirmations = input.confirmations ?? []
  const byDate = (a: { confirmed_at: string }, b: { confirmed_at: string }) => b.confirmed_at.localeCompare(a.confirmed_at)
  const latest = confirmations.filter((c) => c.confirms_gluten_free).sort(byDate)[0]
  const latestAny = [...confirmations].sort(byDate)[0]
  const manufacturerDenied = Boolean(latestAny && !latestAny.confirms_gluten_free)
  const validity = (iso: string) => {
    const until = addMonths(new Date(iso.slice(0, 10) + 'T00:00:00Z'), CONFIRMATION_VALID_MONTHS)
    return { until, valid: until.getTime() >= now.getTime() }
  }
  const confV = latest ? validity(latest.confirmed_at) : null
  // Aussage des Herstellers für sein Sortiment (ganz oder für eine Produktreihe): zählt wie eine Bestätigung (1a)
  const range = input.manufacturerRange
  const rangeV = range ? validity(range.confirmed_at) : null
  // Logo (1b) und automatische Funde (1c, 1d) zählen ab dem Tag der letzten Prüfung
  const checkedV = input.checkedAt ? validity(input.checkedAt) : null
  const certified = Boolean(input.certifiedLabel)
  const certifiedValid = certified && (checkedV?.valid ?? true)
  const valid1ab = !manufacturerDenied && Boolean(certifiedValid || confV?.valid || rangeV?.valid)
  const expired1ab = !valid1ab && !manufacturerDenied && Boolean((certified && !certifiedValid) || (confV && !confV.valid) || (rangeV && !rangeV.valid))
  const untilOf = (...vs: ({ until: Date; valid: boolean } | null)[]) => {
    const ok = vs.filter((v): v is { until: Date; valid: boolean } => Boolean(v?.valid)).sort((a, b) => b.until.getTime() - a.until.getTime())[0]
    return ok ? formatDate(ok.until) : null
  }
  const certifiedByText = CERTIFICATION_TEXT.test(text)

  // Die Einstufung stützt sich allein auf die Zutatenliste. Verpackungstext, Werbeaussagen und Datenbank-Tags
  // (die z. B. Zubereitungshinweise oder Fremdtexte enthalten können) fließen nicht ein.
  // Spurenhinweise stehen oft mitten in der Zutatenliste – vor der Zutatensuche entfernen.
  const { statements: traces, rest: ingredientsRest } = findTraceStatements(ingredients)
  // Zutaten, die als glutenfrei gekennzeichnet sind („glutenfreie Weizenstärke“), zählen nicht als Gluten-Zutat
  const glutenFindings: GlutenFinding[] = findGlutenMatches(ingredientsRest).map((m) => ({ ...m, where: 'zutaten' as const }))
  const glutenSources = [...new Set(glutenFindings.flatMap((f) => f.cereal.split(', ')))]
  const glutenTraces = traces.filter((t) => findGlutenSources(t).length > 0)
  // Gluten in der Liste einer anderen Quelle, aber nicht in der gewählten: Die Listen widersprechen sich.
  const conflicts: GlutenFinding[] = []
  for (const src of otherSources) {
    for (const m of findGlutenMatches(findTraceStatements(normalizeText(src.text)).rest)) {
      if (!glutenFindings.some((f) => f.word.toLowerCase() === m.word.toLowerCase()))
        conflicts.push({ ...m, where: 'quelle', source: src.name })
    }
  }
  const done = (status: GlutenStatus, extra: { validUntil?: string | null; pendingRelease?: boolean; findings?: GlutenFinding[] } = {}): Classification => ({
    status,
    reasons,
    explanation,
    glutenFindings: extra.findings ?? glutenFindings,
    glutenSources,
    traces,
    confirmationValidUntil: extra.validUntil ?? null,
    pendingRelease: extra.pendingRelease ?? false,
  })

  // Stufe 4a: glutenhaltige Zutat – gilt immer, auch bei Bestätigung oder Logo
  if (glutenSources.length) {
    add('In der Zutatenliste stehen glutenhaltige Zutaten:', glutenFindings)
    return done('contains_gluten')
  }

  // Stufe 3a: Widerspruch zwischen den Quellen – lieber nichts behaupten
  if (conflicts.length) {
    for (const name of [...new Set(conflicts.map((f) => f.source))])
      add(
        `Laut ${name} stehen glutenhaltige Zutaten, die in der gewählten Zutatenliste fehlen – die Listen widersprechen sich:`,
        conflicts.filter((f) => f.source === name),
      )
    add('Bitte die Zutatenliste auf der Packung prüfen oder korrigieren.')
    return done('unknown', { findings: conflicts })
  }

  // Stufe 4b: Hersteller hat Glutenfreiheit abgelehnt
  if (manufacturerDenied) {
    const url = /https?:\/\/[^\s„“"]+/.exec(latestAny.note ?? '')?.[0].replace(/[.,;:)]+$/, '')
    if (latestAny.contact === 'Admin-Einstufung')
      add(`Ein Admin hat das Produkt am ${latestAny.confirmed_at} als NICHT glutenfrei festgelegt.${latestAny.note ? ` ${latestAny.note}` : ''}`)
    else if (latestAny.contact === 'Hersteller-Website')
      add(`Hersteller-Website sagt seit ${latestAny.confirmed_at}: Glutenfreiheit wird nicht garantiert.${url ? ` Quelle: ${url}` : ''}${latestAny.note ? ` ${latestAny.note.replace(/https?:\/\/\S+/, '').trim()}` : ''}`)
    else add(`Hersteller hat am ${latestAny.confirmed_at} Glutenfreiheit NICHT bestätigt.${latestAny.note ? ` ${latestAny.note}` : ''}`)
    return done('contains_gluten')
  }

  // Stufe 4b: Der Hersteller nimmt dieses Produkt von seiner Sortiment-Aussage aus (eigene Bestätigung oder Logo gehen vor)
  if (input.manufacturerExclusion && !certifiedValid && !confV?.valid) {
    const ex = input.manufacturerExclusion
    add(
      ex.group
        ? `${ex.manufacturer} sagt für „${ex.term}“: nicht glutenfrei zugesichert, Spuren von Gluten möglich${ex.quote ? ` („${ex.quote}“)` : ''}.`
        : `${ex.manufacturer} nennt dieses Produkt („${ex.term}“) als Ausnahme: Glutenfreiheit wird dafür nicht zugesichert.`,
    )
    return done('contains_gluten')
  }

  // Stufe 1a / 1b: Bestätigung des Herstellers oder Zertifizierungslogo
  if (valid1ab) {
    if (certifiedValid) add('Zertifizierungslogo (durchgestrichene Ähre) auf der Verpackung bestätigt. Quelle: Foto der Packung.')
    if (confV?.valid && latest) {
      // Quelle zum Nachprüfen: Fundstelle der Website-Aussage (steht in der Notiz) oder die Mail des Herstellers
      const isSite = latest.contact === 'Hersteller-Website'
      const url = /https?:\/\/[^\s„“"]+/.exec(latest.note ?? '')?.[0].replace(/[.,;:)]+$/, '') ?? (isSite ? input.sourceUrl : null)
      const who = [latest.contact_name, latest.contact_email ?? latest.contact_domain].filter(Boolean).join(', ')
      const source = url
        ? `Quelle: ${url}`
        : isSite
          ? 'Quelle: Hersteller-Website (die Adresse der Fundstelle ist nicht gespeichert).'
          : `Quelle: Antwort des Herstellers per E-Mail${who ? ` (${who})` : ''}${latest.note ? ` – ${latest.note}` : ''}.`
      if (latest.contact === 'Admin-Einstufung')
        add(`Ein Admin hat das Produkt am ${latest.confirmed_at} als glutenfrei festgelegt (gültig bis ${formatDate(confV.until)}).${latest.note ? ` ${latest.note}` : ''}`)
      else add(`${isSite ? 'Hersteller-Website' : 'Hersteller'} sagt seit ${latest.confirmed_at}: glutenfrei (gültig bis ${formatDate(confV.until)}). ${source}`)
    }
    if (!confV?.valid && rangeV?.valid && range)
      add(
        `${range.manufacturer} hat am ${range.confirmed_at} Glutenfreiheit für ${range.scope ? `„${range.scope}“` : 'das ganze Sortiment'} bestätigt (gültig bis ${formatDate(rangeV.until)})${range.quote ? `: „${range.quote}“` : '.'} Quelle: ${range.source_url ?? 'Antwort des Herstellers per E-Mail'}${input.sourceUrl ? `; Hersteller-Seite: ${input.sourceUrl}` : ''}.`,
      )
    return done('verified_gluten_free', { validUntil: untilOf(confV, rangeV, certifiedValid ? checkedV : null) ?? untilOf(checkedV) })
  }

  // Stufe 4b: Spurenhinweis mit Gluten in der Zutatenliste
  if (glutenTraces.length) {
    add('Spurenhinweis in der Zutatenliste – mögliche Spuren von:', findGlutenMatches(glutenTraces.join(' ')))
    return done('contains_gluten')
  }

  const hasList = Boolean(ingredients)
  const reliableList = input.ingredientsReliable !== false
  // Stufe 1c: Spuren anderer Lebensmittel, aber nicht von Gluten · 1d: keine Spuren und Hersteller-Regel „Spuren immer ausgewiesen“
  const auto1c = hasList && reliableList && traces.length > 0
  const auto1d = hasList && reliableList && traces.length === 0 && Boolean(input.manufacturerRule)
  const released = input.releasedAt !== null // undefined: Datenbank ohne Freigabe-Spalte, gilt als freigegeben

  // Stufe 2: war als glutenfrei eingestuft, aber länger als 6 Monate her
  if (expired1ab || ((auto1c || auto1d) && released && checkedV && !checkedV.valid)) {
    if (latest && confV && !confV.valid)
      add(`Herstellerbestätigung vom ${latest.confirmed_at} ist abgelaufen (älter als ${CONFIRMATION_VALID_MONTHS} Monate).`)
    add(`Das Produkt war als glutenfrei eingestuft, die Prüfung ist aber länger als ${CONFIRMATION_VALID_MONTHS} Monate her. Bitte erneut scannen oder fotografieren.`)
    return done('renew_gluten_free')
  }

  if (certifiedByText && !certified) add('Text deutet auf eine Zertifizierung hin – bitte Logo auf der Verpackung prüfen und bestätigen.')

  // Stufe 3b / 3c: Zutatenliste unsicher gelesen oder fehlt
  if (hasList && !reliableList) {
    add('Die Zutatenliste wurde unsicher gelesen – bitte prüfen oder korrigieren, bevor du dich darauf verlässt.')
    return done('unknown')
  }
  if (!hasList) {
    add('Ohne Zutatenliste ist keine Aussage möglich. Bitte die Zutatenliste fotografieren.')
    return done('unknown')
  }

  if (auto1c || auto1d) {
    add('Keine glutenhaltigen Zutaten gefunden.')
    if (auto1c)
      add(
        `Spurenhinweis ohne Gluten: „${traces.join('; ')}“ (1c). Quelle: Zutatenliste und Spurenhinweis auf der Packung (Foto)${input.sourceUrl ? `; Hersteller-Seite: ${input.sourceUrl}` : ''}.`,
      )
    else
      add(
        `${input.manufacturerRule!.manufacturer} weist Spuren laut eigener Aussage immer aus${input.manufacturerRule!.quote ? `: „${input.manufacturerRule!.quote}“` : ''} – hier steht kein Spurenhinweis (1d).${input.manufacturerRule!.source_url ? ` Quelle: ${input.manufacturerRule!.source_url}` : ''}${input.sourceUrl ? ` Hersteller-Seite: ${input.sourceUrl}` : ''}`,
      )
    if (!released) {
      add('Neues Produkt, Überprüfung ausstehend: Ein Admin gibt die Einstufung „Sicher glutenfrei“ noch frei.')
      return done('unknown', { pendingRelease: true })
    }
    return done('verified_gluten_free', { validUntil: checkedV ? formatDate(checkedV.until) : null })
  }

  // Saubere Zutatenliste, aber nichts bestätigt: nicht sicher bewertbar (Spuren sind offen)
  add('Keine glutenhaltigen Zutaten gefunden.')
  if (GLUTEN_FREE_CLAIM.test(text))
    add('„Glutenfrei“ steht auf der Verpackung, oder auf der Hersteller-Website – aber ohne Zertifizierungslogo oder Bestätigung.')
  add('Der Hersteller hat Glutenfreiheit nicht bestätigt. Spuren von Gluten sind möglich (z. B. aus derselben Fabrik).')
  add('Für „Sicher glutenfrei“: Hersteller anfragen (gilt 6 Monate) oder Zertifizierungslogo bestätigen.')
  return done('unknown')
}

/**
 * Anzeige je Einstufung. `tone` ordnet die fünf Einstufungen den drei Statusfarben der Marke zu
 * (safe / warn / danger, siehe public/brand/BRAND.md); `sub` ist die Unterzeile im Ergebnis-Banner.
 * Unsichere Ergebnisse sind nie „safe“: Unbekannt läuft unter „warn“.
 */
export const STATUS_META: Record<GlutenStatus, { label: string; short: string; tone: 'safe' | 'info' | 'warn' | 'danger' | 'neutral'; sub: string }> = {
  verified_gluten_free: {
    label: 'Sicher glutenfrei',
    short: 'Sicher glutenfrei',
    tone: 'safe',
    sub: 'Vom Hersteller oder durch Zertifikat bestätigt. Gilt 6 Monate.',
  },
  renew_gluten_free: {
    label: 'Glutenfrei – bitte erneuern',
    short: 'Glutenfrei – bitte erneuern',
    tone: 'warn',
    sub: 'Das Produkt war glutenfrei, die Prüfung ist über 6 Monate her. Bitte erneut scannen oder fotografieren.',
  },
  unknown: {
    label: 'Nicht sicher bewertbar',
    short: 'Nicht sicher bewertbar',
    tone: 'info',
    sub: 'Zutaten nicht lesbar, widersprüchlich oder vom Hersteller nicht bestätigt. Bitte Packung prüfen.',
  },
  contains_gluten: { label: 'Gluten', short: 'Gluten', tone: 'danger', sub: 'Enthält Gluten oder Spuren davon. Bei Zöliakie nicht essen.' },
}

/** Hinweis bei Produkten, deren Einstufung „Sicher glutenfrei“ (1c/1d) noch auf die Freigabe wartet. */
export const PENDING_RELEASE_TEXT = 'Neues Produkt, Überprüfung ausstehend'

/** Bezeichnungen zum Status; ein Produkt, das auf Freigabe wartet, zeigt den Hinweis statt der Stufe. */
export function metaFor(status: GlutenStatus, pendingRelease?: boolean) {
  return pendingRelease && status === 'unknown'
    ? { ...STATUS_META.unknown, label: PENDING_RELEASE_TEXT, short: PENDING_RELEASE_TEXT, sub: 'Ein Admin prüft dieses Produkt noch. Bis dahin nicht darauf verlassen – bei Zöliakie vorsichtig.' }
    : STATUS_META[status]
}

/** Kurze Namen für Filter und Statistik (nur dort, wo wenig Platz ist; sonst immer die vollen Namen). */
export const STATUS_FILTER_LABEL: Record<GlutenStatus, string> = {
  verified_gluten_free: 'Sicher glutenfrei',
  renew_gluten_free: 'Bitte erneuern',
  unknown: 'Nicht sicher bewertbar',
  contains_gluten: 'Gluten',
}

/** Hafer verträgt nicht jeder mit Zöliakie – auch glutenfreien nicht. Hinweis, wenn Hafer im Spiel ist. */
export function oatNote(...texts: (string | null | undefined)[]): string | null {
  return texts.some((t) => t && /hafer|oat/i.test(t)) ? 'Hinweis: Hafer – auch glutenfreien – verträgt nicht jeder mit Zöliakie.' : null
}
