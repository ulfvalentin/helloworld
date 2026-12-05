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
