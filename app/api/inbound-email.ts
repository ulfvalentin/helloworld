// Empfang weitergeleiteter Hersteller-Mails (POST /api/inbound-email, aufgerufen vom Webhook von Resend).
//
// Ablauf: Resend empfängt die Mail an die Wheat-Shield-Adresse und meldet sie hierher (signiert). Diese Funktion
// prüft die Signatur, holt Text und Anhang-Liste bei Resend ab und legt die Mail über die Datenbankfunktion
// `ingest_inbound_email` in den Posteingang der App. Die Datenbank nimmt nur Mails von Adressen an, die in der App
// angemeldet sind; die Prüfung und das Speichern als Bestätigung macht danach ein Mensch in der App.
//
// Umgebungsvariablen (nur in Vercel, nie im Code): RESEND_API_KEY, RESEND_WEBHOOK_SECRET, INBOUND_EMAIL_SECRET.

import { createHmac, timingSafeEqual } from 'node:crypto'
import { envMatching, json, SUPABASE_ANON_KEY, SUPABASE_URL } from './_auth.js'

const MAX_BODY = 100000
const TOLERANCE_S = 5 * 60

/**
 * Prüft die Webhook-Signatur von Resend (Svix-Verfahren): HMAC-SHA256 über „id.zeitstempel.inhalt“ mit dem
 * Base64-Teil des Geheimnisses „whsec_…“; der Kopf `svix-signature` enthält eine oder mehrere „v1,<base64>“.
 */
export function verifyWebhook(
  secret: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  payload: string,
  now = Date.now(),
): boolean {
  const { id, timestamp, signature } = headers
  if (!id || !timestamp || !signature) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > TOLERANCE_S) return false
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${payload}`).digest()
  return signature.split(' ').some((part) => {
    const [version, sig] = part.split(',')
    if (version !== 'v1' || !sig) return false
    const given = Buffer.from(sig, 'base64')
    return given.length === expected.length && timingSafeEqual(given, expected)
  })
}

/** Reine Adresse aus „Name <adresse@firma.de>“. */
export function addressOf(from: string | null | undefined): string | null {
  return from?.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0]?.toLowerCase() ?? null
}

/** HTML (auch als data:-URI) in lesbaren Text, Zeilenumbrüche bleiben erhalten. */
export function htmlToText(html: string): string {
  let h = html
  const data = h.match(/^data:[^,]*?(;base64)?,(.*)$/s)
  if (data) h = data[1] ? Buffer.from(data[2], 'base64').toString('utf8') : decodeURIComponent(data[2])
  return h
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&auml;/g, 'ä').replace(/&ouml;/g, 'ö').replace(/&uuml;/g, 'ü')
    .replace(/&Auml;/g, 'Ä').replace(/&Ouml;/g, 'Ö').replace(/&Uuml;/g, 'Ü').replace(/&szlig;/g, 'ß')
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

interface ReceivedEmail {
  id: string
  from: string
  subject: string | null
  created_at: string
  text: string | null
  html: string | null
  authentication?: Record<string, string> | null
  attachments?: { id: string; filename: string | null; content_type: string | null; size: number | null }[]
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return json({ ok: false, error: 'POST erwartet' }, 405)
    const webhookSecret = envMatching(/^resend_webhook_secret$/i)
    const apiKey = envMatching(/^resend_api_key$/i)
    const ingestSecret = envMatching(/^inbound_email_secret$/i)
    if (!webhookSecret || !apiKey || !ingestSecret)
      return json({ ok: false, error: 'RESEND_WEBHOOK_SECRET, RESEND_API_KEY oder INBOUND_EMAIL_SECRET fehlt in Vercel' }, 503)

    const payload = await request.text()
    const signed = verifyWebhook(
      webhookSecret,
      { id: request.headers.get('svix-id'), timestamp: request.headers.get('svix-timestamp'), signature: request.headers.get('svix-signature') },
      payload,
    )
    if (!signed) return json({ ok: false, error: 'Ungültige Signatur' }, 401)

    const event = JSON.parse(payload) as { type?: string; data?: { email_id?: string } }
    if (event.type !== 'email.received' || !event.data?.email_id) return json({ ok: true, ignored: event.type ?? 'unbekannt' })

    const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(event.data.email_id)}`, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000),
    }).catch(() => null)
    if (!res?.ok) {
      console.error('Resend: Mail nicht abrufbar', res?.status)
      return json({ ok: false, error: `Mail bei Resend nicht abrufbar (${res?.status ?? 'keine Antwort'})` }, 502)
    }
    const mail = (await res.json()) as ReceivedEmail
    const from = addressOf(mail.from)
    const body = (mail.text?.trim() || (mail.html ? htmlToText(mail.html) : '')).slice(0, MAX_BODY)

    const rpc = await fetch(`${SUPABASE_URL}/rest/v1/rpc/ingest_inbound_email`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        p_secret: ingestSecret,
        p_from: from ?? '',
        p_subject: mail.subject ?? '',
        p_body: body,
        p_received_at: mail.created_at,
        p_resend_id: mail.id,
        p_attachments: (mail.attachments ?? []).map((a) => ({ id: a.id, filename: a.filename, content_type: a.content_type, size: a.size })),
        p_authentication: mail.authentication ?? {},
      }),
      signal: AbortSignal.timeout(10000),
    }).catch(() => null)
    if (!rpc?.ok) {
      const detail = rpc ? (await rpc.text()).slice(0, 200) : 'keine Antwort'
      console.error('Supabase: ingest_inbound_email fehlgeschlagen', rpc?.status, detail)
      return json({ ok: false, error: `Ablage fehlgeschlagen (${rpc?.status ?? '–'})` }, 502)
    }
    const result = (await rpc.json().catch(() => null)) as string | null
    // Mails von Adressen ohne App-Konto werden verworfen; trotzdem 200, damit Resend nicht erneut zustellt
    if (result !== 'ok' && result !== 'ok_ohne_konto') console.warn('Eingehende Mail nicht übernommen:', result)
    return json({ ok: true, result })
  },
}
