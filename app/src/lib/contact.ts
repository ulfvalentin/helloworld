/** Freemail-Anbieter: deren Domain sagt nichts über den Hersteller aus. */
export const FREE_MAIL = /^(gmail|googlemail|web|gmx|t-online|outlook|hotmail|yahoo|icloud|freenet|posteo|mail|live|me|aol|protonmail|proton)\./i

/** „https://www.Beispiel.de/kontakt“ oder „www.beispiel.de“ → „beispiel.de“. */
export function hostOf(url: string | null | undefined): string | null {
  const s = (url ?? '').trim()
  if (!s) return null
  try {
    return new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).hostname.toLowerCase().replace(/^www\./, '') || null
  } catch {
    return null
  }
}

/**
 * Domain des Herstellers oder Händlers: aus der Absender-Adresse (außer Freemail), sonst aus der Website.
 * Dient als eindeutiges Merkmal, wer ein Produkt bestätigt hat und wen man später fragt.
 */
export function contactDomain(email: string | null | undefined, website?: string | null): string | null {
  const fromMail = (email ?? '').trim().toLowerCase().split('@')[1]?.replace(/^(www|mail|mx|smtp)\./, '')
  if (fromMail && /\.[a-z]{2,}$/.test(fromMail) && !FREE_MAIL.test(fromMail)) return fromMail
  return hostOf(website)
}
