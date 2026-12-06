import { completeFromManufacturer } from '../features/email-import/completeProduct'
import { recordFinding } from './findings'
import { lookupManufacturer, type ManufacturerResult } from './manufacturer'
import { repository } from './repository'
import { sourceFields, stripProduct } from './runCheck'
import type { Product } from '../types'
import { websiteFinding } from './websiteClaim'

const DAY = 864e5

/**
 * Untersucht die Website eines gespeicherten Produkts: ergänzt fehlende Zutaten und das Foto und legt eine eindeutige
 * „glutenfrei“-Aussage als Herstellerbestätigung ab (Admins sofort gültig, sonst nach Freigabe). Gibt das neue
 * Produkt zurück, damit die geänderte Bewertung direkt angezeigt wird.
 */
export async function checkProductSite(product: Product): Promise<{ product: Product; notice: string }> {
  const url = product.source_url
  if (!url) return { product, notice: '' }
  let found: ManufacturerResult | null = null
  const done = await completeFromManufacturer(
    {
      repository,
      lookupManufacturer: async (q) => (found = await lookupManufacturer({ ...q, urls: [url, ...(q.urls ?? [])] })),
    },
    product.id,
    [url],
  )
  const parts = [done.notice]
  let current = done.product ?? product
  const claim = websiteFinding(found)
  const today = new Date().toISOString().slice(0, 10)
  const recent = current.confirmations.some((c) => c.confirms_gluten_free === !claim?.denied && Date.parse(today) - Date.parse(c.confirmed_at) < 30 * DAY)
  if (claim && !recent) {
    let domain: string | null = null
    try {
      domain = new URL(claim.url).hostname.replace(/^www\./, '')
    } catch {
      // ohne Domain
    }
    try {
      current = await repository.addConfirmation(current.id, {
        confirmed_at: today,
        confirms_gluten_free: !claim.denied,
        contact_name: null,
        contact_email: null,
        contact_domain: domain,
        contact: 'Hersteller-Website',
        note: `Hersteller-Website ${claim.url}: „${claim.statement}“`,
      })
      await recordFinding({ product_id: current.id, page_url: claim.url, statement: claim.statement }).catch(() => null)
      parts.push(claim.denied ? `Auf der Website steht: „${claim.statement}“ – als Absage des Herstellers gespeichert.` : `Auf der Website steht: „${claim.statement}“ – als Herstellerangabe gespeichert.`)
    } catch {
      parts.push(`Auf der Website steht: „${claim.statement}“ – konnte aber nicht gespeichert werden.`)
    }
  }
  return { product: (await repository.getById(product.id)) ?? current, notice: parts.filter(Boolean).join(' ') }
}

/**
 * Website eines Produkts eintragen oder ändern (leer: entfernen) und sofort untersuchen.
 * Wirft einen Fehler, wenn die Datenbank die Adresse nicht behalten hat (z. B. fehlende Migration).
 */
export async function saveProductWebsite(product: Product, url: string | null): Promise<{ product: Product; notice: string }> {
  const fields = url ? sourceFields(url, null, product) : {}
  const saved = await repository.saveProduct({ ...stripProduct(product), ...fields, source_url: url }, product.id)
  if ((saved.source_url ?? null) !== url)
    throw new Error('Die Website wurde von der Datenbank nicht gespeichert. Vermutlich fehlt die Migration 20261203000000_product_source_url.sql in Supabase.')
  return url ? checkProductSite(saved) : { product: saved, notice: '' }
}
