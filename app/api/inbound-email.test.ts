import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import handler, { addressOf, htmlToText, verifyWebhook } from './inbound-email'

const SECRET = 'whsec_' + Buffer.from('geheimer-testschluessel').toString('base64')
const sign = (id: string, ts: string, payload: string) =>
  'v1,' + createHmac('sha256', Buffer.from('geheimer-testschluessel')).update(`${id}.${ts}.${payload}`).digest('base64')

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.RESEND_WEBHOOK_SECRET
  delete process.env.RESEND_API_KEY
  delete process.env.INBOUND_EMAIL_SECRET
})

describe('verifyWebhook', () => {
  const now = 1_800_000_000_000
  const ts = String(now / 1000)
  it('akzeptiert eine gültige Signatur (auch unter mehreren)', () => {
    const sig = sign('msg_1', ts, '{"a":1}')
    expect(verifyWebhook(SECRET, { id: 'msg_1', timestamp: ts, signature: `v1,AAAA ${sig}` }, '{"a":1}', now)).toBe(true)
  })
  it('lehnt veränderten Inhalt, falsches Geheimnis und alte Zeitstempel ab', () => {
    const sig = sign('msg_1', ts, '{"a":1}')
    expect(verifyWebhook(SECRET, { id: 'msg_1', timestamp: ts, signature: sig }, '{"a":2}', now)).toBe(false)
    expect(verifyWebhook('whsec_' + Buffer.from('anders').toString('base64'), { id: 'msg_1', timestamp: ts, signature: sig }, '{"a":1}', now)).toBe(false)
    expect(verifyWebhook(SECRET, { id: 'msg_1', timestamp: ts, signature: sig }, '{"a":1}', now + 10 * 60_000)).toBe(false)
    expect(verifyWebhook(SECRET, { id: null, timestamp: ts, signature: sig }, '{"a":1}', now)).toBe(false)
  })
})

describe('addressOf / htmlToText', () => {
  it('liest die Adresse aus „Name <adresse>“', () => {
    expect(addressOf('Ulf Muster <Ulf@Example.de>')).toBe('ulf@example.de')
    expect(addressOf(null)).toBeNull()
  })
  it('macht aus HTML (auch data:-URI) lesbaren Text', () => {
    expect(htmlToText('<p>Unser K&auml;se ist <b>glutenfrei</b>.</p><p>Gr&uuml;&szlig;e</p>')).toBe('Unser Käse ist glutenfrei .\nGrüße')
    const uri = 'data:text/html;base64,' + Buffer.from('<div>Hallo</div><div>Welt</div>').toString('base64')
    expect(htmlToText(uri)).toBe('Hallo\nWelt')
  })
})

describe('Webhook', () => {
  function request(payload: string, signature?: string) {
    const ts = String(Math.floor(Date.now() / 1000))
    return new Request('https://x.test/api/inbound-email', {
      method: 'POST',
      headers: { 'svix-id': 'msg_1', 'svix-timestamp': ts, 'svix-signature': signature ?? sign('msg_1', ts, payload) },
      body: payload,
    })
  }
  const configure = () => {
    process.env.RESEND_WEBHOOK_SECRET = SECRET
    process.env.RESEND_API_KEY = 're_test'
    process.env.INBOUND_EMAIL_SECRET = 'ingest'
  }

  it('meldet fehlende Einrichtung mit 503', async () => {
    const res = await handler.fetch(request('{}'))
    expect(res.status).toBe(503)
  })

  it('lehnt unsignierte Aufrufe ab', async () => {
    configure()
    const res = await handler.fetch(request('{"type":"email.received"}', 'v1,falsch'))
    expect(res.status).toBe(401)
  })

  it('holt die Mail bei Resend und legt sie über die Datenbankfunktion ab', async () => {
    configure()
    const calls: { url: string; body?: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined })
        if (url.startsWith('https://api.resend.com/'))
          return Response.json({
            id: 'em_1',
            from: 'Ulf <ulf@example.de>',
            subject: 'WG: Anfrage Gluten',
            created_at: '2026-11-30T10:00:00Z',
            text: null,
            html: '<p>Das Produkt ist glutenfrei.</p>',
            authentication: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
            attachments: [{ id: 'a1', filename: 'zertifikat.pdf', content_type: 'application/pdf', size: 1000 }],
          })
        return Response.json('ok')
      }),
    )
    const res = await handler.fetch(request(JSON.stringify({ type: 'email.received', data: { email_id: 'em_1' } })))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, result: 'ok' })
    expect(calls[0].url).toBe('https://api.resend.com/emails/receiving/em_1')
    expect(calls[1].url).toMatch(/\/rest\/v1\/rpc\/ingest_inbound_email$/)
    expect(calls[1].body).toMatchObject({
      p_secret: 'ingest',
      p_from: 'ulf@example.de',
      p_subject: 'WG: Anfrage Gluten',
      p_body: 'Das Produkt ist glutenfrei.',
      p_resend_id: 'em_1',
      p_attachments: [{ filename: 'zertifikat.pdf' }],
    })
  })

  it('ignoriert andere Ereignisse', async () => {
    configure()
    const res = await handler.fetch(request(JSON.stringify({ type: 'email.sent', data: {} })))
    expect(await res.json()).toMatchObject({ ok: true, ignored: 'email.sent' })
  })
})
