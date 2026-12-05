import { decideFindings } from './findings'
import { supabase } from './supabase'

export interface PendingConfirmation {
  id: string
  product_id: string
  confirmed_at: string
  contact_name: string | null
  contact_email: string | null
  note: string | null
  product: { name: string | null; brand: string | null } | null
}

/** Positive Herstellerbestätigungen, die noch auf Freigabe warten (nur Admins sehen und nutzen das). */
export async function listPending(): Promise<PendingConfirmation[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('manufacturer_confirmations')
    .select('id, product_id, confirmed_at, contact_name, contact_email, note, product:products(name, brand)')
    .is('approved_at', null)
    .eq('confirms_gluten_free', true)
    .order('created_at', { ascending: false })
    .limit(100)
  return error ? [] : ((data ?? []) as unknown as PendingConfirmation[])
}

/** Bestätigung freigeben – erst dann zählt sie als „Sicher glutenfrei lt. Hersteller“. */
export async function approveConfirmation(id: string): Promise<void> {
  if (!supabase) return
  const user = (await supabase.auth.getUser()).data.user
  const { data, error } = await supabase
    .from('manufacturer_confirmations')
    .update({ approved_at: new Date().toISOString(), approved_by: user?.id ?? null })
    .eq('id', id)
    .select('id, product_id')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new Error('Freigabe nicht erlaubt – nur Admins können freigeben.')
  await decideFindings(data[0].product_id as string, 'bestaetigt').catch(() => undefined)
}

/** Bestätigung ablehnen (z. B. falsch verstandene Aussage der Website): sie wird gelöscht, die Fundstelle als falsch gemerkt. */
export async function rejectConfirmation(id: string): Promise<void> {
  if (!supabase) return
  const { data: row } = await supabase.from('manufacturer_confirmations').select('product_id').eq('id', id).maybeSingle()
  const { error } = await supabase.from('manufacturer_confirmations').delete().eq('id', id)
  if (error) throw new Error(error.message)
  if (row?.product_id) await decideFindings(row.product_id as string, 'abgelehnt').catch(() => undefined)
}
