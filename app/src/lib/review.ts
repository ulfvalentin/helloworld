import { supabase } from './supabase'

/** Was Admins kontrollieren sollen: neue Produkte und offene Anmerkungen. Ohne Datenbank/Migration: 0. */
export async function countReview(): Promise<{ products: number; notes: number }> {
  if (!supabase) {
    // Demo: aus dem Browser-Speicher zählen
    try {
      const products = (JSON.parse(localStorage.getItem('glutencheck.products.v1') ?? '[]') as { reviewed_at?: string | null }[]).filter((x) => x.reviewed_at === null).length
      const notes = (JSON.parse(localStorage.getItem('ws-demo-notes') ?? '[]') as { status: string; seen_at?: string | null }[]).filter((x) => x.status === 'neu' && !x.seen_at).length
      return { products, notes }
    } catch {
      return { products: 0, notes: 0 }
    }
  }
  const noteCount = async () => {
    const q = supabase!.from('product_notes').select('id', { count: 'exact', head: true }).eq('status', 'neu')
    const withSeen = await q.is('seen_at', null)
    if (!withSeen.error) return withSeen
    // Datenbank noch ohne seen_at: alle offenen zählen
    return await supabase!.from('product_notes').select('id', { count: 'exact', head: true }).eq('status', 'neu')
  }
  const [p, n] = await Promise.all([supabase.from('products').select('id', { count: 'exact', head: true }).is('reviewed_at', null), noteCount()])
  return { products: p.error ? 0 : (p.count ?? 0), notes: n.error ? 0 : (n.count ?? 0) }
}

/** Produkt als kontrolliert markieren (nur Admins; die Datenbank prüft das). */
export async function markReviewed(productId: string): Promise<void> {
  if (!supabase) {
    try {
      const all = JSON.parse(localStorage.getItem('glutencheck.products.v1') ?? '[]') as { id: string; reviewed_at?: string | null }[]
      localStorage.setItem('glutencheck.products.v1', JSON.stringify(all.map((x) => (x.id === productId ? { ...x, reviewed_at: new Date().toISOString() } : x))))
    } catch {
      // egal
    }
    return
  }
  const { data, error } = await supabase.from('products').update({ reviewed_at: new Date().toISOString() }).eq('id', productId).select('id')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new Error('Nur Admins können Produkte als kontrolliert markieren.')
}
