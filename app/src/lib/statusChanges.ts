import { STATUS_META } from './classify'
import { repository, withStatus } from './repository'
import { supabase } from './supabase'
import type { GlutenStatus, Product } from '../types'

/** Eine geänderte Einstufung nach neuen Regeln (für Admins gekennzeichnet, bis sie angesehen wurde). */
export interface StatusChange {
  product_id: string
  old_status: GlutenStatus
  new_status: GlutenStatus
  /** „Neues Produkt, Überprüfung ausstehend“ gehört zur Anzeige der Stufe */
  old_pending: boolean
  new_pending: boolean
  reason: string
  created_at: string
}

export const statusLabel = (s: GlutenStatus, pending = false) => (pending && s === 'unknown' ? 'Überprüfung ausstehend' : STATUS_META[s].short)

const DEMO_KEY = 'ws-demo-status-changes'
const demo = (): (StatusChange & { seen_at?: string | null })[] => {
  try {
    return JSON.parse(localStorage.getItem(DEMO_KEY) ?? '[]')
  } catch {
    return []
  }
}

/**
 * Berechnet alle Produkte mit den (neuen) Regeln neu und liefert die, deren Einstufung sich geändert hat.
 * `before`: die Produkte mit ihrer Einstufung vor den neuen Regeln.
 */
export function changesAfterRules(before: Product[], reason: string): { product: Product; change: StatusChange }[] {
  const out: { product: Product; change: StatusChange }[] = []
  for (const p of before) {
    const now = withStatus(p)
    const oldPending = p.pending_release === true
    const newPending = now.pending_release === true
    if (now.status === p.status && oldPending === newPending) continue
    out.push({
      product: now,
      change: { product_id: p.id, old_status: p.status, new_status: now.status, old_pending: oldPending, new_pending: newPending, reason, created_at: new Date().toISOString() },
    })
  }
  return out
}

/** Nach neuen Regeln: alle Produkte neu prüfen, geänderte speichern und für Admins kennzeichnen. */
export async function recheckAfterRules(before: Product[], reason: string): Promise<{ checked: number; changes: { product: Product; change: StatusChange }[] }> {
  const changes = changesAfterRules(before, reason)
  if (!supabase) {
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify([...changes.map((c) => ({ ...c.change, seen_at: null })), ...demo()]))
    } catch {
      // egal
    }
    return { checked: before.length, changes }
  }
  for (const { product, change } of changes) {
    await supabase.from('products').update({ status: product.status, status_reasons: product.status_reasons }).eq('id', product.id)
    await supabase.from('product_status_changes').insert({
      product_id: change.product_id,
      old_status: change.old_status,
      new_status: change.new_status,
      old_pending: change.old_pending,
      new_pending: change.new_pending,
      reason: change.reason,
    })
  }
  return { checked: before.length, changes }
}

/** Eine Regel ändern (anlegen, ändern, löschen) und danach alle Produkte neu bewerten. */
export async function recheckAround(reason: string, action: () => Promise<void>): ReturnType<typeof recheckAfterRules> {
  const before = await allProductsForRecheck()
  await action()
  return recheckAfterRules(before, reason)
}

export async function allProductsForRecheck(): Promise<Product[]> {
  return repository.listAllProducts().catch(() => [])
}

/** Noch nicht angesehene Änderungen (je Produkt die neueste), für die Kennzeichnung bei Admins. */
export async function listUnseenChanges(): Promise<Map<string, StatusChange>> {
  const map = new Map<string, StatusChange>()
  if (!supabase) {
    for (const c of demo()) if (!c.seen_at && !map.has(c.product_id)) map.set(c.product_id, c)
    return map
  }
  const { data, error } = await supabase
    .from('product_status_changes')
    .select('product_id, old_status, new_status, old_pending, new_pending, reason, created_at')
    .is('seen_at', null)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) return map
  for (const c of (data ?? []) as StatusChange[]) if (!map.has(c.product_id)) map.set(c.product_id, c)
  return map
}

/** Admin hat das Produkt angesehen: die Kennzeichnung verschwindet. */
export async function markChangeSeen(productId: string): Promise<void> {
  if (!supabase) {
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify(demo().map((c) => (c.product_id === productId ? { ...c, seen_at: new Date().toISOString() } : c))))
    } catch {
      // egal
    }
    return
  }
  await supabase.from('product_status_changes').update({ seen_at: new Date().toISOString() }).eq('product_id', productId).is('seen_at', null)
}
