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
  /** wann jemand die Mail zum ersten Mal geöffnet hat (`null`: neu) */
  opened_at?: string | null
}

/** Adresse, an die Hersteller-Mails weitergeleitet werden (in Vercel über VITE_INBOUND_EMAIL änderbar). */
export const INBOUND_ADDRESS = (import.meta.env.VITE_INBOUND_EMAIL as string | undefined) || 'bestaetigung@in.wheatshield.de'

/** `ready: false`, wenn die Tabelle noch fehlt (Migration nicht ausgeführt) oder keine Datenbank angebunden ist. */
export async function listInbox(): Promise<{ ready: boolean; mails: InboxMail[] }> {
  // Demo-Modus: Posteingang aus dem Browser-Speicher (zum Ausprobieren, sonst leer)
  if (!supabase) return { ready: true, mails: demoMails().filter((m) => m.status === 'neu') }
  const query = (cols: string) =>
    supabase!.from('inbound_emails').select(cols).eq('status', 'neu').order('received_at', { ascending: false }).limit(50)
  const base = 'id, received_at, forwarded_by_email, subject, body, attachments, authentication, status'
  let { data, error } = await query(`${base}, opened_at`)
  // Datenbank noch ohne opened_at (Migration 20261204000000): alles gilt als neu
  if (error && /opened_at/.test(error.message)) ({ data, error } = await query(base))
  if (error) return { ready: false, mails: [] }
  return { ready: true, mails: (data ?? []) as unknown as InboxMail[] }
}

const DEMO_KEY = 'ws-demo-inbox'
function demoMails(): InboxMail[] {
  try {
    return JSON.parse(localStorage.getItem(DEMO_KEY) ?? '[]') as InboxMail[]
  } catch {
    return []
  }
}
function demoUpdate(id: string, p: Partial<InboxMail>) {
  try {
    localStorage.setItem(DEMO_KEY, JSON.stringify(demoMails().map((m) => (m.id === id ? { ...m, ...p } : m))))
  } catch {
    // egal
  }
}

export async function markInbox(id: string, status: 'erledigt' | 'verworfen'): Promise<void> {
  if (!supabase) return demoUpdate(id, { status })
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

/** Mail als gelesen markieren (erstes Öffnen). Fehlt die Spalte noch, passiert nichts. */
export async function markOpened(id: string): Promise<void> {
  if (!supabase) return demoUpdate(id, { opened_at: new Date().toISOString() })
  await supabase.from('inbound_emails').update({ opened_at: new Date().toISOString() }).eq('id', id).is('opened_at', null)
}

/** Anzahl neuer, noch nicht geöffneter Mails (für den grünen Punkt auf der Startseite). */
export async function countNewInbox(): Promise<number> {
  const { ready, mails } = await listInbox().catch(() => ({ ready: false, mails: [] as InboxMail[] }))
  return ready ? mails.filter((m) => !m.opened_at).length : 0
}
