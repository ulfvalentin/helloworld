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
  confirmations?: { confirmed_at: string; confirms_gluten_free: boolean; approved_at?: string | null }[]
  /**
   * Freigegebene Hersteller-Regel „Spuren werden immer ausgewiesen“: Ohne glutenhaltige Zutaten und ohne
   * Spurenhinweis gilt das Produkt dann als „Sicher glutenfrei lt. Hersteller“.
   */
  manufacturerRule?: { manufacturer: string; quote?: string | null } | null
  /**
   * Freigegebene Aussage des Herstellers für sein ganzes Sortiment („alle Produkte glutenfrei“).
   * Zählt wie eine Herstellerbestätigung (6 Monate ab `confirmed_at`); eine Absage zu diesem Produkt geht vor.
   */
  manufacturerRange?: { manufacturer: string; quote?: string | null; confirmed_at: string } | null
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
  /** „Vorläufig glutenfrei“: Herstellerangabe wartet auf die Prüfung durch einen Admin */
  provisional?: boolean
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

/** Anzeige „Vorläufig glutenfrei“: Hersteller sagt „glutenfrei“ (Website/Mail), die finale Prüfung durch einen Admin steht noch aus. */
export const PROVISIONAL_META = {
  label: 'Vorläufig glutenfrei: finale Prüfung steht aus',
  short: 'Vorläufig glutenfrei, Prüfung steht aus',
  sub: 'Der Hersteller sagt „glutenfrei“. Ein Admin prüft das noch. Bis dahin nicht darauf verlassen – bei Zöliakie vorsichtig.',
}

/** Wartet eine positive Herstellerangabe auf die Freigabe, obwohl sonst nur „Nicht bestätigt“ gälte? */
export function isProvisional(status: GlutenStatus, confirmations?: { confirms_gluten_free: boolean; approved_at?: string | null }[]): boolean {
  return status === 'unverified_gluten_free' && (confirmations ?? []).some((c) => c.confirms_gluten_free && c.approved_at === null)
}

/** Bezeichnungen zum Status; mit wartender Herstellerangabe „Vorläufig glutenfrei“. */
export function metaFor(status: GlutenStatus, confirmations?: { confirms_gluten_free: boolean; approved_at?: string | null }[]) {
  return isProvisional(status, confirmations) ? { ...STATUS_META[status], ...PROVISIONAL_META } : STATUS_META[status]
}

export function classify(input: ClassificationInput): Classification {
  const r = classifyCore(input)
  return { ...r, provisional: isProvisional(r.status, input.confirmations) }
}

function classifyCore(input: ClassificationInput): Omit<Classification, 'provisional'> {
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

  // --- Herstellerbestätigung (max. 6 Monate alt) ---
  // Positive Bestätigungen zählen erst nach Freigabe; Absagen gelten sofort (Vorsicht geht vor)
  const counted = (input.confirmations ?? []).filter((c) => !c.confirms_gluten_free || c.approved_at !== null)
  const pending = (input.confirmations ?? []).filter((c) => c.confirms_gluten_free && c.approved_at === null)
  const positive = counted
    .filter((c) => c.confirms_gluten_free)
    .sort((a, b) => b.confirmed_at.localeCompare(a.confirmed_at))
  const latest = positive[0]
  let confirmationValidUntil: string | null = null
  let confirmationValid = false
  if (latest) {
    const until = addMonths(new Date(latest.confirmed_at + 'T00:00:00Z'), CONFIRMATION_VALID_MONTHS)
    confirmationValidUntil = formatDate(until)
    confirmationValid = until.getTime() >= now.getTime()
  }
  const latestAny = [...counted].sort((a, b) =>
    b.confirmed_at.localeCompare(a.confirmed_at),
  )[0]
  const manufacturerDenied = latestAny && !latestAny.confirms_gluten_free
  // Sortiment-Aussage des Herstellers: gilt, solange sie nicht abgelaufen ist
  const range = input.manufacturerRange
  const rangeUntil = range ? addMonths(new Date(range.confirmed_at + 'T00:00:00Z'), CONFIRMATION_VALID_MONTHS) : null
  const rangeValid = Boolean(range && rangeUntil && rangeUntil.getTime() >= now.getTime())

  // --- Zertifizierung ---
  const certifiedByText = CERTIFICATION_TEXT.test(text)
  const certified = Boolean(input.certifiedLabel)

  // Die Einstufung stützt sich allein auf die Zutatenliste. Verpackungstext, Werbeaussagen und Datenbank-Tags
  // (die z. B. Zubereitungshinweise oder Fremdtexte enthalten können) fließen nicht ein.
  // Spurenhinweise stehen oft mitten in der Zutatenliste – vor der Zutatensuche entfernen.
  const { statements: traces, rest: ingredientsRest } = findTraceStatements(ingredients)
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

  // 1) Sicher glutenfrei lt. Hersteller (Logo oder Herstellerbestätigung)
  if (!manufacturerDenied && (certified || confirmationValid || rangeValid)) {
    if (certified) {
      add('Zertifizierungslogo (durchgestrichene Ähre) auf der Verpackung bestätigt.')
    }
    if (confirmationValid) {
      add(
        `Hersteller hat am ${latest.confirmed_at} Glutenfreiheit bestätigt (gültig bis ${confirmationValidUntil}).`,
      )
    }
    if (!confirmationValid && rangeValid && range) {
      add(
        `${range.manufacturer} hat am ${range.confirmed_at} Glutenfreiheit für das ganze Sortiment bestätigt (gültig bis ${formatDate(rangeUntil!)})${range.quote ? `: „${range.quote}“` : '.'}`,
      )
    }
    if (glutenSources.length) {
      add(
        `Hinweis: Zutatenliste nennt ${glutenSources.join(', ')} – bei zertifizierten Produkten unter 20 ppm (z. B. glutenfreie Weizenstärke).`,
      )
    }
    return {
      status: 'verified_gluten_free',
      reasons,
      explanation,
      glutenFindings,
      glutenSources,
      traces,
      confirmationValidUntil: confirmationValid || !rangeValid ? confirmationValidUntil : formatDate(rangeUntil!),
    }
  }

  if (manufacturerDenied) {
    add(`Hersteller hat am ${latestAny.confirmed_at} Glutenfreiheit NICHT bestätigt.`)
  } else if (latest && !confirmationValid) {
    add(
      `Herstellerbestätigung vom ${latest.confirmed_at} ist abgelaufen (älter als ${CONFIRMATION_VALID_MONTHS} Monate) – bitte erneut anfragen.`,
    )
  }
  if (pending.length) add(`Herstellerbestätigung vom ${pending[0].confirmed_at} wartet noch auf Freigabe durch einen Admin.`)
  if (certifiedByText && !certified) {
    add(
      'Text deutet auf eine Zertifizierung hin – bitte Logo auf der Verpackung prüfen und bestätigen.',
    )
  }

  // 2) Enthält Gluten
  if (glutenSources.length) {
    add('In der Zutatenliste stehen glutenhaltige Zutaten:', glutenFindings)
    return { status: 'contains_gluten', reasons, explanation, glutenFindings, glutenSources, traces, confirmationValidUntil }
  }

  // 2b) Widerspruch zwischen den Quellen: lieber nichts behaupten
  if (conflicts.length) {
    for (const name of [...new Set(conflicts.map((f) => f.source))])
      add(
        `Laut ${name} stehen glutenhaltige Zutaten, die in der gewählten Zutatenliste fehlen – die Listen widersprechen sich:`,
        conflicts.filter((f) => f.source === name),
      )
    add('Bitte die Zutatenliste auf der Packung prüfen oder korrigieren.')
    return { status: 'unknown', reasons, explanation, glutenFindings: conflicts, glutenSources, traces, confirmationValidUntil }
  }

  // 3) Spuren von Gluten (nur, wenn der Hinweis in der Zutatenliste steht)
  if (glutenTraces.length || manufacturerDenied) {
    if (glutenTraces.length)
      add('Spurenhinweis in der Zutatenliste – mögliche Spuren von:', findGlutenMatches(glutenTraces.join(' ')))
    return { status: 'may_contain_gluten', reasons, explanation, glutenFindings, glutenSources, traces, confirmationValidUntil }
  }

  // 4) Keine glutenhaltigen Zutaten (auch wenn „glutenfrei“ draufsteht, aber ohne Logo/Bestätigung)
  const claim = GLUTEN_FREE_CLAIM.test(text)
  if (ingredients) {
    if (input.ingredientsReliable === false) {
      add('Die Zutatenliste wurde unsicher gelesen – bitte prüfen oder korrigieren, bevor du dich darauf verlässt.')
      return { status: 'unknown', reasons, explanation, glutenFindings, glutenSources, traces, confirmationValidUntil }
    }
    // Hersteller-Regel: Spuren werden immer ausgewiesen – ohne Spurenhinweis also keine Spuren
    if (input.manufacturerRule && !manufacturerDenied && traces.length === 0) {
      add('Keine glutenhaltigen Zutaten und kein Spurenhinweis.')
      add(
        `${input.manufacturerRule.manufacturer} weist Spuren laut eigener Aussage immer aus${input.manufacturerRule.quote ? `: „${input.manufacturerRule.quote}“` : ''}.`,
      )
      return { status: 'verified_gluten_free', reasons, explanation, glutenFindings, glutenSources, traces, confirmationValidUntil }
    }
    add('Keine glutenhaltigen Zutaten gefunden.')
    if (claim)
      add('„Glutenfrei“ steht auf der Verpackung, oder auf der Hersteller-Website – aber ohne Zertifizierungslogo.')
    if (traces.length) add(`Spurenhinweis ohne Gluten: „${traces.join('; ')}“.`)
    add('Spuren von Gluten sind möglich (z. B. aus derselben Fabrik) – der Hersteller hat es nicht ausgeschlossen.')
    add(
      'Für „Sicher glutenfrei“: Hersteller anfragen (gilt 6 Monate) oder Zertifizierungslogo bestätigen.',
    )
    return { status: 'unverified_gluten_free', reasons, explanation, glutenFindings, glutenSources, traces, confirmationValidUntil }
  }

  add('Ohne Zutatenliste ist keine Aussage möglich. Bitte die Zutatenliste fotografieren.')
  return { status: 'unknown', reasons, explanation, glutenFindings, glutenSources, traces, confirmationValidUntil }
}

/**
 * Anzeige je Einstufung. `tone` ordnet die fünf Einstufungen den drei Statusfarben der Marke zu
 * (safe / warn / danger, siehe public/brand/BRAND.md); `sub` ist die Unterzeile im Ergebnis-Banner.
 * Unsichere Ergebnisse sind nie „safe“: Unbekannt läuft unter „warn“.
 */
export const STATUS_META: Record<GlutenStatus, { label: string; short: string; tone: 'safe' | 'info' | 'warn' | 'danger' | 'neutral'; sub: string }> = {
  verified_gluten_free: { label: 'Glutenfrei laut Hersteller', short: 'Glutenfrei laut Hersteller', tone: 'safe', sub: 'Der Hersteller bestätigt: glutenfrei.' },
  unverified_gluten_free: {
    label: 'Nicht bestätigt: keine Gluten-Zutaten gefunden',
    short: 'Nicht bestätigt, keine Gluten-Zutat',
    tone: 'info',
    sub: 'Der Hersteller hat Glutenfreiheit nicht bestätigt. Spuren sind möglich – bei Zöliakie vorsichtig.',
  },
  may_contain_gluten: { label: 'Spuren von Gluten möglich', short: 'Spuren von Gluten möglich', tone: 'warn', sub: 'Für Zöliakie nicht geeignet.' },
  contains_gluten: { label: 'Enthält Gluten', short: 'Enthält Gluten', tone: 'danger', sub: 'Bei Zöliakie nicht essen.' },
  unknown: { label: 'Nicht sicher bewertbar', short: 'Nicht sicher bewertbar', tone: 'neutral', sub: 'Zutaten nicht lesbar oder widersprüchlich. Bitte Packung prüfen.' },
}

/** Kurze Namen für Filter und Statistik (nur dort, wo wenig Platz ist; sonst immer die vollen Namen). */
export const STATUS_FILTER_LABEL: Record<GlutenStatus, string> = {
  verified_gluten_free: 'Vom Hersteller bestätigt',
  unverified_gluten_free: 'Nicht bestätigt',
  may_contain_gluten: 'Spuren möglich',
  contains_gluten: 'Enthält Gluten',
  unknown: 'Unbekannt',
}

/** Hafer verträgt nicht jeder mit Zöliakie – auch glutenfreien nicht. Hinweis, wenn Hafer im Spiel ist. */
export function oatNote(...texts: (string | null | undefined)[]): string | null {
  return texts.some((t) => t && /hafer|oat/i.test(t)) ? 'Hinweis: Hafer – auch glutenfreien – verträgt nicht jeder mit Zöliakie.' : null
}
