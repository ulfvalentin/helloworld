import { decideFindings } from './findings'
import { supabase } from './supabase'

import type { Product } from '../types'
import { repository } from './repository'

/** Produkte, deren „Sicher glutenfrei“ (1c/1d) noch auf die Freigabe durch einen Admin wartet. */
export async function listPendingRelease(): Promise<Product[]> {
  return (await repository.listProducts().catch(() => [])).filter((p) => p.pending_release)
}

/** Bestätigung ablehnen (z. B. falsch verstandene Aussage der Website): sie wird gelöscht, die Fundstelle als falsch gemerkt. */
export async function rejectConfirmation(id: string): Promise<void> {
  if (!supabase) return
  const { data: row } = await supabase.from('manufacturer_confirmations').select('product_id').eq('id', id).maybeSingle()
  const { error } = await supabase.from('manufacturer_confirmations').delete().eq('id', id)
  if (error) throw new Error(error.message)
  if (row?.product_id) await decideFindings(row.product_id as string, 'abgelehnt').catch(() => undefined)
}
