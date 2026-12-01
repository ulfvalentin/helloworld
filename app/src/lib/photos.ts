import { supabase } from './supabase'

/** Lange Seite gespeicherter Fotos: Zutatenliste bleibt lesbar, Speicher bleibt klein (meist 200–400 KB). */
const MAX_SIDE = 1600
const BUCKET = 'scan-photos'

/** Verkleinert ein Foto auf höchstens 1600 px und speichert es als JPEG. */
export async function shrinkToJpeg(file: Blob, maxSide = MAX_SIDE): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  if (!blob) throw new Error('Foto konnte nicht verkleinert werden')
  return blob
}

export interface ProductPhoto {
  id: string
  path: string
  created_at: string
  /** zeitlich begrenzter Link zum Anzeigen (privater Speicher) */
  url: string | null
}

/**
 * Legt die Fotos eines Scans beim Produkt ab (Supabase Storage, Ordner = Produkt-ID) und vermerkt sie in
 * `product_photos`. Gibt zurück, wie viele gespeichert wurden; Fehler brechen das Speichern des Produkts nicht ab.
 */
export async function uploadProductPhotos(productId: string, files: File[]): Promise<{ saved: number; failed: number }> {
  if (!supabase || files.length === 0) return { saved: 0, failed: 0 }
  const user = (await supabase.auth.getUser()).data.user
  let saved = 0
  const stamp = Date.now()
  for (const [i, file] of files.entries()) {
    try {
      const jpeg = await shrinkToJpeg(file)
      const path = `${productId}/${stamp}-${i + 1}.jpg`
      const up = await supabase.storage.from(BUCKET).upload(path, jpeg, { contentType: 'image/jpeg', upsert: false })
      if (up.error) throw up.error
      const row = await supabase.from('product_photos').insert({ product_id: productId, path, created_by: user?.id ?? null })
      if (row.error) throw row.error
      saved++
    } catch (e) {
      console.error('Foto nicht gespeichert', e)
    }
  }
  return { saved, failed: files.length - saved }
}

/** Gespeicherte Fotos eines Produkts, neueste zuerst, mit Anzeige-Links (1 Stunde gültig). */
export async function listProductPhotos(productId: string): Promise<ProductPhoto[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('product_photos')
    .select('id, path, created_at')
    .eq('product_id', productId)
    .order('created_at', { ascending: false })
  if (error || !data?.length) return []
  const signed = await supabase.storage.from(BUCKET).createSignedUrls(
    data.map((p) => p.path),
    3600,
  )
  return data.map((p, i) => ({ ...p, url: signed.data?.[i]?.signedUrl ?? null }))
}
