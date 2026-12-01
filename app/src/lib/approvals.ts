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
    .select('id')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new Error('Freigabe nicht erlaubt – nur Admins können freigeben.')
}
