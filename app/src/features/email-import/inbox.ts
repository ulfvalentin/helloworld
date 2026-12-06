import { demoAward } from '../../lib/coins'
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
  /** `null`: Absender hat kein Konto in der App (Mail trotzdem im Posteingang, damit Admins alles sehen) */
  forwarded_by?: string | null
  /** wann jemand die Mail zum ersten Mal geöffnet hat (`null`: neu) */
  opened_at?: string | null
}

/** Adresse, an die Hersteller-Mails weitergeleitet werden (in Vercel über VITE_INBOUND_EMAIL änderbar). */
export const INBOUND_ADDRESS = (import.meta.env.VITE_INBOUND_EMAIL as string | undefined) || 'bestaetigung@in.wheatshield.de'

/** Alle eingegangenen Mails (auch erledigte und verworfene) für Admins. `ready: false`, wenn die Tabelle noch fehlt (Migration nicht ausgeführt) oder keine Datenbank angebunden ist. */
export async function listInbox(): Promise<{ ready: boolean; mails: InboxMail[] }> {
  // Demo-Modus: Posteingang aus dem Browser-Speicher (zum Ausprobieren, sonst leer)
  if (!supabase) return { ready: true, mails: demoMails() }
  const query = (cols: string) =>
    supabase!.from('inbound_emails').select(cols).order('received_at', { ascending: false }).limit(100)
  const base = 'id, received_at, forwarded_by, forwarded_by_email, subject, body, attachments, authentication, status'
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
  if (!supabase) {
    if (status === 'erledigt') demoAward('email', id)
    return demoUpdate(id, { status })
  }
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
  return ready ? mails.filter((m) => m.status === 'neu' && !m.opened_at).length : 0
}

/** Eine vom Nutzer weitergeleitete Mail mit Stand der Bearbeitung („Meine E-Mails“). */
export interface MyMail {
  id: string
  received_at: string
  subject: string | null
  status: InboxMail['status']
}

/** Wie die App den Stand einer weitergeleiteten Mail erklärt. */
export function mailStatusInfo(status: InboxMail['status']): { label: string; hint: string; tone: 'pending' | 'ok' | 'off' } {
  if (status === 'erledigt') return { label: 'Übernommen', hint: 'In der Datenbank eingetragen. Danke – das gab 10 Coins.', tone: 'ok' }
  if (status === 'verworfen') return { label: 'Nicht übernommen', hint: 'Die Mail wurde nicht verwendet. Du kannst gern eine neue weiterleiten.', tone: 'off' }
  return { label: 'In Prüfung', hint: 'Ein Admin schaut sich die Mail an.', tone: 'pending' }
}

/** Alle Mails, die der angemeldete Nutzer weitergeleitet hat, neueste zuerst. */
export async function listMyMails(): Promise<MyMail[] | null> {
  if (!supabase) return demoMails().map(({ id, received_at, subject, status }) => ({ id, received_at, subject, status }))
  const user = (await supabase.auth.getUser()).data.user
  if (!user) return null
  const { data, error } = await supabase
    .from('inbound_emails')
    .select('id, received_at, subject, status')
    .eq('forwarded_by', user.id)
    .order('received_at', { ascending: false })
    .limit(50)
  return error ? null : ((data ?? []) as MyMail[])
}
