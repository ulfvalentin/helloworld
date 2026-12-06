import { rulesFor } from './rules'
import { classify } from './classify'
import { supabase } from './supabase'
import type { ConfirmationInput, ManufacturerConfirmation, Product, ProductInput } from '../types'

export interface Repository {
  mode: 'supabase' | 'local'
  listProducts(search?: string): Promise<Product[]>
  /** Alle Produkte (für die Neubewertung nach neuen Regeln), nicht nur die ersten 200 */
  listAllProducts(): Promise<Product[]>
  getById(id: string): Promise<Product | null>
  getByBarcode(barcode: string): Promise<Product | null>
  /** Legt an oder aktualisiert (per `id` bzw. Barcode) und speichert die aktuelle Einstufung. */
  saveProduct(input: ProductInput, id?: string): Promise<Product>
  addConfirmation(productId: string, input: ConfirmationInput): Promise<Product>
  /** Hinterlegt Domain und E-Mail des Herstellers/Händlers am Produkt (leere Werte überschreiben nichts). */
  setContact(productId: string, contact: { contact_domain: string | null; contact_email: string | null }): Promise<void>
  recordScan(productId: string, ocrText: string | null): Promise<void>
  /** Löscht das Produkt samt Herstellerbestätigungen. Wirft, wenn es nicht gelöscht werden durfte. */
  deleteProduct(id: string): Promise<void>
  /** Admin gibt die Einstufung „Sicher glutenfrei“ (1c/1d) eines Produkts frei. */
  releaseProduct(id: string): Promise<Product>
}

/** Stuft ein Produkt anhand seiner gespeicherten Daten neu ein (Bestätigungen altern!). */
export function withStatus<T extends Omit<Product, 'status' | 'status_reasons'>>(p: T): T & Pick<Product, 'status' | 'status_reasons' | 'pending_release'> {
  const c = classify({
    ...rulesFor(p),
    ingredientsText: p.ingredients_text,
    labelText: p.label_text,
    certifiedLabel: p.certified_label,
    confirmations: p.confirmations,
    releasedAt: p.released_at,
    checkedAt: (p.info_updated_at ?? p.released_at ?? p.updated_at)?.slice(0, 10) ?? null,
  })
  return { ...p, status: c.status, status_reasons: c.reasons, pending_release: c.pendingRelease === true }
}

function matches(p: Product, search?: string): boolean {
  if (!search) return true
  const q = search.toLowerCase()
  return [p.name, p.brand, p.barcode].some((v) => v?.toLowerCase().includes(q))
}

// ---------------------------------------------------------------- Supabase

const SELECT = '*, confirmations:manufacturer_confirmations(*)'

function fromRow(row: Record<string, unknown>): Product {
  const confirmations = ((row.confirmations as ManufacturerConfirmation[]) ?? []).sort((a, b) =>
    b.confirmed_at.localeCompare(a.confirmed_at),
  )
  return withStatus({ ...(row as unknown as Product), confirmations })
}

function supabaseRepository(): Repository {
  const db = supabase!
  const repo: Repository = {
    mode: 'supabase',
    async listProducts(search) {
      let q = db.from('products').select(SELECT).order('updated_at', { ascending: false }).limit(200)
      if (search) {
        const s = search.replace(/[%,()]/g, ' ')
        q = q.or(`name.ilike.%${s}%,brand.ilike.%${s}%,barcode.eq.${s}`)
      }
      const { data, error } = await q
      if (error) throw error
      return data.map(fromRow)
    },
    async listAllProducts() {
      const all: Product[] = []
      for (let from = 0; from < 20000; from += 500) {
        const { data, error } = await db.from('products').select(SELECT).order('created_at', { ascending: true }).range(from, from + 499)
        if (error) throw error
        all.push(...data.map(fromRow))
        if (data.length < 500) break
      }
      return all
    },
    async getById(id) {
      const { data, error } = await db.from('products').select(SELECT).eq('id', id).maybeSingle()
      if (error) throw error
      return data ? fromRow(data) : null
    },
    async getByBarcode(barcode) {
      const { data, error } = await db.from('products').select(SELECT).eq('barcode', barcode).maybeSingle()
      if (error) throw error
      return data ? fromRow(data) : null
    },
    async saveProduct(input, id) {
      const existing = id ? await repo.getById(id) : input.barcode ? await repo.getByBarcode(input.barcode) : null
      const { status, status_reasons } = withStatus({
        ...input,
        id: '',
        created_at: '',
        updated_at: '',
        confirmations: existing?.confirmations ?? [],
      })
      const write = (row: Record<string, unknown>) =>
        existing
          ? db.from('products').update(row).eq('id', existing.id).select('id').single()
          : db.from('products').insert(row).select('id').single()
      const row = { ...input, status, status_reasons, info_updated_at: new Date().toISOString() }
      let { data, error } = await write(row)
      // Datenbank noch ohne neuere Spalten (20261101000000_product_info_date.sql, 20261202000000_contact_domain.sql):
      // die fehlenden weglassen und erneut speichern
      let legacy: Record<string, unknown> = row
      // Jede Spalte einzeln: fehlt nur eine Migration, gehen die übrigen Angaben (z. B. die Website) nicht mit verloren
      const groups = [['contact_domain'], ['contact_email'], ['source_url'], ['reviewed_at'], ['info_updated_at']]
      for (let i = 0; i < groups.length && error; i++) {
        const cols = groups.find((g) => g.some((c) => error!.message.includes(c)))
        if (!cols) break
        legacy = Object.fromEntries(Object.entries(legacy).filter(([k]) => !cols.includes(k)))
        ;({ data, error } = await write(legacy))
      }
      if (error || !data) throw error ?? new Error('Speichern fehlgeschlagen')
      return (await repo.getById(data.id))!
    },
    async addConfirmation(productId, input) {
      let { error } = await db.from('manufacturer_confirmations').insert({ ...input, product_id: productId })
      if (error && /contact_domain/.test(error.message)) {
        // Datenbank noch ohne die Spalte aus 20261202000000_contact_domain.sql
        const { contact_domain: _d, ...rest } = input
        ;({ error } = await db.from('manufacturer_confirmations').insert({ ...rest, product_id: productId }))
      }
      if (error && /contact_(name|email)/.test(error.message)) {
        // Datenbank noch ohne die Spalten aus 20261031000000_confirmation_contact_fields.sql: alles in `contact` ablegen
        const { contact_name, contact_email, contact, ...rest } = input
        ;({ error } = await db.from('manufacturer_confirmations').insert({
          ...rest,
          contact: [contact_name, contact_email, contact].filter(Boolean).join(' · ') || null,
          product_id: productId,
        }))
      }
      if (error) throw error
      const product = (await repo.getById(productId))!
      // gespeicherten Status aktualisieren, damit Listen/Abfragen in der DB stimmen
      await db.from('products').update({ status: product.status, status_reasons: product.status_reasons }).eq('id', productId)
      return product
    },
    async releaseProduct(id) {
      const user = (await db.auth.getUser()).data.user
      const { data, error } = await db.from('products').update({ released_at: new Date().toISOString(), released_by: user?.id ?? null }).eq('id', id).select('id')
      if (error) throw new Error(error.message)
      if (!data?.length) throw new Error('Freigabe nicht erlaubt – nur Admins können freigeben.')
      return (await repo.getById(id))!
    },
    async setContact(productId, contact) {
      const row = Object.fromEntries(Object.entries(contact).filter(([, v]) => v))
      if (Object.keys(row).length === 0) return
      const { error } = await db.from('products').update(row).eq('id', productId)
      // Ohne die Spalten (Migration 20261202000000 nicht ausgeführt) bleibt der Kontakt nur an der Bestätigung
      if (error && !/contact_domain|contact_email/.test(error.message)) throw error
    },
    async deleteProduct(id) {
      const { data, error } = await db.from('products').delete().eq('id', id).select('id')
      if (error) throw error
      // Ohne passende Löschrichtlinie meldet Supabase keinen Fehler, löscht aber nichts
      if (!data?.length)
        throw new Error('Der Eintrag konnte nicht gelöscht werden. Nur wer ihn angelegt hat, darf ihn löschen (Migration 20261102000000 ausgeführt?).')
    },
    async recordScan(productId, ocrText) {
      await db.from('scans').insert({ product_id: productId, ocr_text: ocrText })
    },
  }
  return repo
}

// ---------------------------------------------------------------- lokal (Demo)

const KEY = 'glutencheck.products.v1'

function load(): Product[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]')
  } catch {
    return []
  }
}

function store(products: Product[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(products))
  } catch {
    // Speicher voll oder gesperrt – Demo-Modus arbeitet dann nur im Speicher
  }
}

function localRepository(): Repository {
  return {
    mode: 'local',
    async listProducts(search) {
      return load()
        .map(withStatus)
        .filter((p) => matches(p, search))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    },
    async listAllProducts() {
      return load().map(withStatus)
    },
    async getById(id) {
      const p = load().find((x) => x.id === id)
      return p ? withStatus(p) : null
    },
    async getByBarcode(barcode) {
      const p = load().find((x) => x.barcode === barcode)
      return p ? withStatus(p) : null
    },
    async saveProduct(input, id) {
      const all = load()
      const now = new Date().toISOString()
      const idx = all.findIndex((x) => (id ? x.id === id : input.barcode && x.barcode === input.barcode))
      const base = idx >= 0 ? all[idx] : { id: crypto.randomUUID(), created_at: now, confirmations: [] }
      const product = withStatus({ ...base, ...input, updated_at: now, info_updated_at: now } as Product)
      if (idx >= 0) all[idx] = product
      else all.push(product)
      store(all)
      return product
    },
    async addConfirmation(productId, input) {
      const all = load()
      const p = all.find((x) => x.id === productId)
      if (!p) throw new Error('Produkt nicht gefunden')
      p.confirmations = [
        { ...input, id: crypto.randomUUID(), product_id: productId, created_at: new Date().toISOString() },
        ...p.confirmations,
      ].sort((a, b) => b.confirmed_at.localeCompare(a.confirmed_at))
      p.updated_at = new Date().toISOString()
      Object.assign(p, withStatus(p))
      store(all)
      return p
    },
    async releaseProduct(id) {
      const all = load()
      const p = all.find((x) => x.id === id)
      if (!p) throw new Error('Produkt nicht gefunden')
      p.released_at = new Date().toISOString()
      Object.assign(p, withStatus(p))
      store(all)
      return p
    },
    async setContact(productId, contact) {
      const all = load()
      const p = all.find((x) => x.id === productId)
      if (!p) return
      if (contact.contact_domain) p.contact_domain = contact.contact_domain
      if (contact.contact_email) p.contact_email = contact.contact_email
      store(all)
    },
    async deleteProduct(id) {
      store(load().filter((p) => p.id !== id))
    },
    async recordScan() {},
  }
}

export const repository: Repository = supabase ? supabaseRepository() : localRepository()
