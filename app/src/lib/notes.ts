import { supabase } from './supabase'

export interface ProductNote {
  id: string
  product_id: string
  author_email: string | null
  note: string
  status: 'neu' | 'erledigt'
  /** wann ein Admin sie zum ersten Mal gesehen hat (fehlt bei alter Datenbank) */
  seen_at?: string | null
  created_at: string
}

const DEMO = 'ws-demo-notes'
const demo = (): ProductNote[] => {
  try {
    return JSON.parse(localStorage.getItem(DEMO) ?? '[]') as ProductNote[]
  } catch {
    return []
  }
}
const saveDemo = (n: ProductNote[]) => {
  try {
    localStorage.setItem(DEMO, JSON.stringify(n))
  } catch {
    // egal
  }
}

/** Anmerkungen zu einem Produkt, neueste zuerst. Admins sehen alle, andere nur ihre eigenen (Datenbank-Regel). */
export async function listNotes(productId: string): Promise<ProductNote[]> {
  if (!supabase) return demo().filter((n) => n.product_id === productId)
  const { data, error } = await supabase
    .from('product_notes')
    .select('id, product_id, author_email, note, status, created_at')
    .eq('product_id', productId)
    .order('created_at', { ascending: false })
  return error ? [] : ((data ?? []) as ProductNote[])
}

export async function addNote(productId: string, note: string): Promise<void> {
  const text = note.trim()
  if (!text) return
  if (!supabase) {
    saveDemo([{ id: crypto.randomUUID(), product_id: productId, author_email: 'demo', note: text, status: 'neu', created_at: new Date().toISOString() }, ...demo()])
    return
  }
  const user = (await supabase.auth.getUser()).data.user
  const { error } = await supabase.from('product_notes').insert({ product_id: productId, note: text, author_id: user?.id, author_email: user?.email ?? null })
  if (error) throw new Error(/product_notes/.test(error.message) ? 'Anmerkungen sind noch nicht eingerichtet (Migration 20261208000000 fehlt).' : error.message)
}

/** Anmerkung als erledigt markieren (nur Admins). */
export async function markNoteDone(id: string): Promise<void> {
  if (!supabase) return saveDemo(demo().map((n) => (n.id === id ? { ...n, status: 'erledigt' as const } : n)))
  const { data, error } = await supabase.from('product_notes').update({ status: 'erledigt', handled_at: new Date().toISOString() }).eq('id', id).select('id')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new Error('Nur Admins können Anmerkungen abschließen.')
}

export interface OpenNote extends ProductNote {
  product: { name: string | null; brand: string | null } | null
}

/** Alle offenen Anmerkungen mit Produktname, neueste zuerst (Admins sehen alle; andere bekommen nur ihre eigenen). */
export async function listOpenNotes(): Promise<OpenNote[]> {
  if (!supabase) {
    let products: { id: string; name: string | null; brand: string | null }[] = []
    try {
      products = JSON.parse(localStorage.getItem('glutencheck.products.v1') ?? '[]')
    } catch {
      // egal
    }
    return demo()
      .filter((n) => n.status === 'neu' && !n.seen_at)
      .map((n) => ({ ...n, product: products.find((p) => p.id === n.product_id) ?? null }))
  }
  const query = (unseenOnly: boolean) => {
    let q = supabase!
      .from('product_notes')
      .select('id, product_id, author_email, note, status, created_at, product:products(name, brand)')
      .eq('status', 'neu')
      .order('created_at', { ascending: false })
      .limit(100)
    if (unseenOnly) q = q.is('seen_at', null)
    return q
  }
  let { data, error } = await query(true)
  // Datenbank noch ohne seen_at (Migration 20261209000000): alle offenen zeigen
  if (error && /seen_at/.test(error.message)) ({ data, error } = await query(false))
  return error ? [] : ((data ?? []) as unknown as OpenNote[])
}

/** Admin hat das Produkt angesehen: seine offenen Anmerkungen gelten als gesehen (kein Hinweis mehr, bleiben aber stehen). */
export async function markNotesSeen(productId: string): Promise<void> {
  if (!supabase) return saveDemo(demo().map((n) => (n.product_id === productId && !n.seen_at ? { ...n, seen_at: new Date().toISOString() } : n)))
  const { error } = await supabase
    .from('product_notes')
    .update({ seen_at: new Date().toISOString() })
    .eq('product_id', productId)
    .eq('status', 'neu')
    .is('seen_at', null)
  if (error && !/seen_at/.test(error.message)) throw new Error(error.message)
}
