import { supabase } from '../../lib/supabase'

/** Eine an Wheat Shield weitergeleitete Mail im Posteingang (Tabelle `inbound_emails`). */
export interface InboxMail {
  id: string
  received_at: string
  forwarded_by_email: string
  subject: string | null
  body: string
  attachments: { filename: string | null; content_type: string | null; size: number | null }[]
  authentication: { spf?: string; dkim?: string; dmarc?: string }
  status: 'neu' | 'erledigt' | 'verworfen'
}

/** Adresse, an die Hersteller-Mails weitergeleitet werden (in Vercel über VITE_INBOUND_EMAIL änderbar). */
export const INBOUND_ADDRESS = (import.meta.env.VITE_INBOUND_EMAIL as string | undefined) || 'bestaetigung@in.wheatshield.de'

/** `ready: false`, wenn die Tabelle noch fehlt (Migration nicht ausgeführt) oder keine Datenbank angebunden ist. */
export async function listInbox(): Promise<{ ready: boolean; mails: InboxMail[] }> {
  // Demo-Modus: Abschnitt zum Weiterleiten trotzdem zeigen (leerer Posteingang)
  if (!supabase) return { ready: true, mails: [] }
  const { data, error } = await supabase
    .from('inbound_emails')
    .select('id, received_at, forwarded_by_email, subject, body, attachments, authentication, status')
    .eq('status', 'neu')
    .order('received_at', { ascending: false })
    .limit(50)
  if (error) return { ready: false, mails: [] }
  return { ready: true, mails: (data ?? []) as InboxMail[] }
}

export async function markInbox(id: string, status: 'erledigt' | 'verworfen'): Promise<void> {
  if (!supabase) return
  const user = (await supabase.auth.getUser()).data.user
  const { error } = await supabase
    .from('inbound_emails')
    .update({ status, handled_at: new Date().toISOString(), handled_by: user?.id ?? null })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

/** Text für die Auswertung: Kopfzeilen wie in einer .eml, damit Betreff und Weiterleitung erkannt werden. */
export function inboxRaw(mail: Pick<InboxMail, 'subject' | 'forwarded_by_email' | 'received_at' | 'body'>): string {
  return [`Subject: ${mail.subject ?? ''}`, `From: ${mail.forwarded_by_email}`, `Date: ${new Date(mail.received_at).toUTCString()}`, '', mail.body].join('\n')
}

/** Hinweis, wenn der Absender der Weiterleitung nicht sicher belegt ist (SPF/DKIM/DMARC nicht bestanden). */
export function authWarning(auth: InboxMail['authentication']): string | null {
  const results = [auth.dmarc, auth.dkim, auth.spf].filter(Boolean).map((r) => String(r).toLowerCase())
  if (results.length === 0) return null
  return results.some((r) => r === 'pass') ? null : 'Absender nicht sicher bestätigt – bitte prüfen, ob die Mail wirklich von diesem Konto stammt.'
}
