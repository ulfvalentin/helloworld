import type { ManufacturerResult } from './manufacturer'

/** Aussage der Hersteller-Seite zu genau diesem Produkt: „Es ist glutenfrei.“ */
export interface WebsiteClaim {
  statement: string
  url: string
}

const POSITIVE = /gluten[\s-]*frei|gluten[\s-]*free|ohne gluten/i
// Einschränkungen und Verneinungen: dann keine eindeutige Zusage
const HEDGED = /nicht|kein|nur\s+(?:bei|wenn|in)|spur|kann\b|könn|kreuz|enth[aä]lt|enthalten|verarbeit|hergestellt\s+(?:in|auf)|ohne\s+gew[aä]hr|möglich/i

/**
 * Sagt die Hersteller-Seite des Produkts eindeutig, dass es glutenfrei ist? Nur für die genaue Produktseite
 * (kein ähnliches Produkt, keine Händlerseite) und nur, wenn keine Aussage der Seite einschränkt.
 */
export function websiteGlutenFreeClaim(m: ManufacturerResult | null | undefined): WebsiteClaim | null {
  if (!m?.found || !m.exact || m.source === 'haendler' || !m.sourceUrl) return null
  const statements = m.glutenStatements ?? []
  if (statements.some((s) => HEDGED.test(s))) return null
  const statement = statements.find((s) => POSITIVE.test(s))
  // `url`: die Seite, auf der die Aussage steht (oft nicht die Produktseite, sondern „Über uns“ o. Ä.)
  return statement ? { statement: statement.replace(/\s+/g, ' ').trim(), url: m.statementUrl ?? m.sourceUrl } : null
}

/** Eindeutige Verneinung: „… kann kein Gluten garantiert werden“, „nicht glutenfrei“, „Spuren von Gluten“ u. Ä. (gleiche Regel wie in der Suche). */
export const DENIAL =
  /(nicht|kein\w*)\s+(?:\w+\s+){0,3}garantier|garantier\w*\s+(?:wir\s+)?nicht|keine\s+garantie|nicht\s+(?:\w+\s+)?glutenfrei|nicht\s+frei\s+von\s+gluten|\benth[aä]lt(?:en)?\s+(?!kein)(?:\w+\s+)?gluten|spuren\s+(?:von\s+)?(?:gluten|weizen|getreide)|kreuzkontamin|nicht\s+aus(?:zu)?schlie/i

/** Die Hersteller-Seite (z. B. FAQ) sagt, dass Glutenfreiheit nicht garantiert wird: zählt wie eine Absage des Herstellers. */
export function websiteGlutenDenial(m: ManufacturerResult | null | undefined): WebsiteClaim | null {
  const sources = m?.statementSources ?? []
  const hit = sources.find((s) => DENIAL.test(s.statement) && !/kein\w*\s+gluten\s+(?:enth|verwend|zutat)/i.test(s.statement))
  return hit ? { statement: hit.statement.replace(/\s+/g, ' ').trim(), url: hit.url } : null
}

/** Aussage der Hersteller-Seite zu Gluten: Verneinung (Absage) geht vor „glutenfrei“. */
export function websiteFinding(m: ManufacturerResult | null | undefined): (WebsiteClaim & { denied: boolean }) | null {
  const denial = websiteGlutenDenial(m)
  if (denial) return { ...denial, denied: true }
  const claim = websiteGlutenFreeClaim(m)
  return claim ? { ...claim, denied: false } : null
}
