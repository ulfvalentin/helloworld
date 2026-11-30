import { useEffect, useRef, useState } from 'react'
import { CheckIcon, ImageUpIcon, MailIcon } from '../../components/icons'
import { StatusBadge } from '../../components/StatusBadge'
import { contactDomain } from '../../lib/contact'
import { lookupManufacturer } from '../../lib/manufacturer'
import { repository } from '../../lib/repository'
import { EMPTY_INPUT } from '../../lib/runCheck'
import type { Product } from '../../types'
import { analyzeEmail, type EmailAnalysis, type MailProduct } from './analyzeEmail'
import { completeFromManufacturer } from './completeProduct'
import { authWarning, INBOUND_ADDRESS, type InboxMail, inboxRaw, listInbox, markInbox } from './inbox'

const words = (s: string | null) => (s ?? '').toLowerCase().split(/[^a-zäöüß0-9]+/).filter((w) => w.length >= 3)

/** Vorhandene Produkte, die zum Produkt aus der Mail passen: per Barcode, sonst per Namensähnlichkeit. */
async function findCandidates(p: Pick<MailProduct, 'name' | 'brand' | 'barcode'>): Promise<Product[]> {
  const found = new Map<string, Product>()
  if (p.barcode) {
    const hit = await repository.getByBarcode(p.barcode)
    if (hit) found.set(hit.id, hit)
  }
  const wanted = words(p.name)
  for (const w of wanted.slice(0, 2)) {
    for (const hit of await repository.listProducts(w)) found.set(hit.id, hit)
  }
  const score = (x: Product) => {
    const have = new Set(words(`${x.name} ${x.brand}`))
    return wanted.filter((w) => have.has(w)).length / Math.max(wanted.length, 1)
  }
  return [...found.values()]
    .filter((x) => (p.barcode && x.barcode === p.barcode) || score(x) >= 0.5)
    .sort((a, b) => score(b) - score(a))
    .slice(0, 5)
}

const today = () => new Date().toISOString().slice(0, 10)
const formatDate = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })

/** Ein Produkt in der Prüfung: Vorschlag aus der Mail plus Auswahl, wohin es in der Datenbank gehört. */
interface Row {
  key: number
  include: boolean
  /** in der kompakten Liste aufgeklappt */
  open: boolean
  name: string
  brand: string
  barcode: string
  positive: boolean
  unclear: boolean
  quote: string | null
  candidates: Product[]
  /** id eines vorhandenen Produkts oder „new“ */
  target: string
}

let rowKey = 0
const toRow = (p: MailProduct, candidates: Product[] = []): Row => ({
  key: ++rowKey,
  include: true,
  open: false,
  name: p.name,
  brand: p.brand,
  barcode: p.barcode,
  positive: p.verdict === 'yes',
  unclear: p.verdict === 'unclear',
  quote: p.quote,
  candidates,
  target: candidates[0]?.id ?? 'new',
})

/** Ab so vielen Produkten zeigt die Prüfung eine Mengenangabe und eine kompakte Liste. */
const COMPACT_FROM = 4

/**
 * E-Mails von Herstellern oder Händlern: weitergeleitete Mails aus dem Posteingang oder eingefügter Text / .eml.
 * Die KI erkennt alle Produkte mit ihrer Aussage zu Gluten; nach der Kontrolle landen sie mit der Bestätigung in
 * der Datenbank. Domain und E-Mail des Herstellers/Händlers werden am Produkt hinterlegt (für Rückfragen).
 */
export function EmailImport({ onSaved }: { onSaved: (p: Product, notice?: string) => void }) {
  const [raw, setRaw] = useState('')
  const [inbox, setInbox] = useState<{ ready: boolean; mails: InboxMail[] } | null>(null)
  const [loadingInbox, setLoadingInbox] = useState(false)
  const [fromInbox, setFromInbox] = useState<InboxMail | null>(null)
  const [analysis, setAnalysis] = useState<EmailAnalysis | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [company, setCompany] = useState('')
  const [domain, setDomain] = useState('')
  const [date, setDate] = useState(today())
  const [mailNote, setMailNote] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [contact, setContact] = useState('')
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState<'save' | 'lookup'>('save')
  const [saved, setSaved] = useState<{ product: Product; notice?: string }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Nach dem Auslesen zum Ergebnis scrollen (auf dem Handy sonst außerhalb des Bildschirms)
  const result = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (analysis || saved) result.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }, [analysis, saved])

  const loadInbox = () => {
    setLoadingInbox(true)
    return listInbox()
      .catch(() => ({ ready: false, mails: [] }))
      .then((r) => setInbox(r))
      .finally(() => setLoadingInbox(false))
  }
  useEffect(() => {
    void loadInbox()
  }, [])

  async function read(text: string, mail: InboxMail | null = null) {
    setError(null)
    setSaved(null)
    if (!text.trim()) return
    setReading(true)
    setFromInbox(mail)
    let a: EmailAnalysis
    try {
      a = await analyzeEmail(text)
    } catch {
      setAnalysis(null)
      setReading(false)
      setError('Die E-Mail konnte nicht gelesen werden. Bitte nur den Text der Antwort einfügen.')
      return
    }
    const products = a.products.length ? a.products : [{ name: '', brand: a.manufacturer, barcode: '', verdict: 'unclear' as const, quote: null }]
    const withCandidates = await Promise.all(products.map(async (p) => toRow(p, await findCandidates(p).catch(() => []))))
    const p = a.parsed
    setAnalysis(a)
    setRows(withCandidates)
    setCompany(a.manufacturer)
    setDomain(a.domain ?? '')
    setDate(a.date ?? today())
    setMailNote(`E-Mail${p.subject ? ` „${p.subject}“` : ''}${p.fromName ?? a.contactName ? ` von ${p.fromName ?? a.contactName}` : ''}`)
    setContactName(a.contactName)
    setContactEmail(a.contactEmail)
    setContact(a.contactExtra)
    setReading(false)
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const text = await file.text()
    setRaw(text)
    await read(text)
  }

  function openMail(mail: InboxMail) {
    setRaw(mail.body)
    void read(inboxRaw(mail), mail)
  }

  function close() {
    setAnalysis(null)
    setFromInbox(null)
    setRaw('')
    setError(null)
  }

  async function discard(mail: InboxMail) {
    setError(null)
    try {
      await markInbox(mail.id, 'verworfen')
      setInbox((i) => i && { ...i, mails: i.mails.filter((m) => m.id !== mail.id) })
      if (fromInbox?.id === mail.id) close()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const chosen = rows.filter((r) => r.include)
  const canSave = chosen.length > 0 && chosen.every((r) => r.target !== 'new' || r.name.trim())
  const compact = rows.length >= COMPACT_FROM
  const confirmedCount = chosen.filter((r) => r.positive).length

  async function save() {
    setBusy(true)
    setStage('save')
    setError(null)
    const dom = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '') || contactDomain(contactEmail, null)
    const email = contactEmail.trim() || null
    try {
      const ids: { id: string; confirmations: Product['confirmations'] }[] = []
      for (const r of chosen) {
        let id = r.target === 'new' ? null : r.target
        if (!id) {
          const created = await repository.saveProduct({
            ...EMPTY_INPUT,
            name: r.name.trim() || null,
            brand: r.brand.trim() || null,
            barcode: r.barcode.trim() || null,
          })
          id = created.id
        }
        const done = await repository.addConfirmation(id, {
          confirmed_at: date,
          confirms_gluten_free: r.positive,
          contact_name: contactName.trim() || null,
          contact_email: email,
          contact_domain: dom,
          contact: [company.trim(), contact.trim()].filter(Boolean).join(' · ') || null,
          note: [r.quote && `„${r.quote}“`, analysis?.wholeRange && `Sortiment: „${analysis.wholeRange}“`, mailNote].filter(Boolean).join(' – ') || null,
        })
        await repository.setContact(id, { contact_domain: dom, contact_email: email })
        ids.push({ id, confirmations: done.confirmations })
      }
      if (fromInbox) {
        await markInbox(fromInbox.id, 'erledigt').catch(() => undefined)
        setInbox((i) => i && { ...i, mails: i.mails.filter((m) => m.id !== fromInbox.id) })
      }
      // Immer auch die Herstellerseite befragen: Zutaten und Produktfoto ergänzen, was dem Eintrag fehlt
      setStage('lookup')
      const site = analysis?.website ? [`https://${analysis.website.replace(/^https?:\/\//, '')}`] : dom ? [`https://${dom}`] : []
      const results = await Promise.all(
        ids.map(async ({ id, confirmations }) => {
          const done = await completeFromManufacturer({ repository, lookupManufacturer }, id, site).catch(() => null)
          const product = done?.product ?? (await repository.getById(id))
          return product ? { product: { ...product, confirmations }, notice: done?.notice } : null
        }),
      )
      const list = results.filter((r): r is { product: Product; notice: string | undefined } => r !== null)
      if (list.length === 1) onSaved(list[0].product, list[0].notice)
      else {
        setSaved(list)
        close()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  /** Eingabe der Mail: vor dem Auslesen oben, danach als „Ausgelesene E-Mail“ ganz unten. */
  const input = (
    <div className="stack" data-section="mail-input">
      {analysis ? <h3>Ausgelesene E-Mail</h3> : inbox?.ready && <p className="muted small">Oder Text einfügen bzw. .eml-Datei hochladen:</p>}
      <textarea rows={analysis ? 12 : 8} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="E-Mail-Text einfügen …" aria-label="E-Mail-Text" />
      <div className="photo-buttons">
        <button className={analysis ? 'photo-button secondary' : 'photo-button'} type="button" onClick={() => read(raw, fromInbox)} disabled={!raw.trim() || reading}>
          <MailIcon /> {reading ? 'Lese E-Mail …' : analysis ? 'Erneut auslesen' : 'E-Mail auslesen'}
        </button>
        {!analysis && (
          <label className="photo-button secondary">
            <ImageUpIcon /> Datei hochladen
            <input type="file" accept=".eml,.txt,message/rfc822,text/plain" onChange={onFile} hidden />
          </label>
        )}
      </div>
    </div>
  )

  const warning = fromInbox ? authWarning(fromInbox.authentication ?? {}) : null
  return (
    <div className="page stack" data-page="email-import">
      <div className="stack">
        <h1>E-Mail vom Hersteller</h1>
        {!analysis &&
          (inbox?.ready ? (
            <p className="muted">
              Leite Antworten von Herstellern oder Händlern an <strong>{INBOUND_ADDRESS}</strong> weiter – von der Adresse, mit der du
              hier angemeldet bist. Sie erscheinen dann hier zur Prüfung.
            </p>
          ) : (
            <p className="muted">Füge die Antwort ein oder lade eine .eml-Datei hoch – danach prüfst du das Erkannte.</p>
          ))}
      </div>

      {inbox?.ready && !analysis && (
        <div className="card stack" data-section="inbox">
          <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <h3>Posteingang{inbox.mails.length ? ` (${inbox.mails.length})` : ''}</h3>
            <button type="button" className="secondary" onClick={() => void loadInbox()} disabled={loadingInbox} style={{ flex: '0 0 auto' }}>
              {loadingInbox ? 'Lade …' : 'Aktualisieren'}
            </button>
          </div>
          {inbox.mails.length === 0 && <p className="muted small">Keine neuen weitergeleiteten Mails.</p>}
          {inbox.mails.map((m) => (
            <div key={m.id} className="stack" style={{ gap: 6 }}>
              <strong>{m.subject || '(ohne Betreff)'}</strong>
              <span className="muted small">
                {formatDate(m.received_at)} · weitergeleitet von {m.forwarded_by_email}
                {m.attachments?.length ? ` · ${m.attachments.length} Anhang${m.attachments.length > 1 ? 'e' : ''}` : ''}
              </span>
              <div className="photo-buttons">
                <button className="photo-button" type="button" onClick={() => openMail(m)} disabled={reading || busy}>
                  <MailIcon /> {reading && fromInbox?.id === m.id ? 'Lese …' : 'Prüfen'}
                </button>
                <button className="photo-button secondary" type="button" onClick={() => discard(m)} disabled={reading || busy}>
                  Verwerfen
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {!analysis && input}

      {!analysis && error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {saved && (
        <div className="card stack" ref={result}>
          <h3>{saved.length} Produkte gespeichert</h3>
          {saved.map(({ product, notice }) => (
            <div key={product.id} className="stack" style={{ gap: 4 }}>
              <button type="button" className="secondary" onClick={() => onSaved(product, notice)}>
                {product.name ?? 'Unbenannt'}
                {product.brand ? ` (${product.brand})` : ''}
              </button>
              {notice && <span className="muted small">{notice}</span>}
            </div>
          ))}
        </div>
      )}

      {analysis && (
        <div className="card stack" ref={result} data-section="recognized">
          <h3>Erkannt</h3>
          {fromInbox && (
            <p className="muted small">
              {fromInbox.subject ? `„${fromInbox.subject}“ · ` : ''}weitergeleitet von {fromInbox.forwarded_by_email} am {formatDate(fromInbox.received_at)}
              {fromInbox.attachments?.length
                ? ` · Anhänge (noch nicht ausgewertet): ${fromInbox.attachments.map((a) => a.filename ?? 'ohne Namen').join(', ')}`
                : ''}
            </p>
          )}
          {warning && <p className="notice-box warn">{warning}</p>}
          {analysis.source === 'regeln' && (
            <p className="muted small">
              Ohne KI ausgewertet{analysis.aiError ? ` (${analysis.aiError})` : ''} – es wird nur ein Produkt erkannt. Weitere bitte unten hinzufügen.
            </p>
          )}

          <h4>Hersteller / Händler</h4>
          <label>
            Firma
            <input value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="off" />
          </label>
          <div className="row">
            <label>
              Domain
              <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="beispiel.de" autoComplete="off" inputMode="url" />
            </label>
            <label>
              Antwort vom
              <input type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
          </div>
          <label>
            E-Mail für Rückfragen
            <input type="email" inputMode="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} autoComplete="off" />
          </label>
          <label>
            Ansprechpartner
            <input value={contactName} onChange={(e) => setContactName(e.target.value)} autoComplete="off" />
          </label>
          <label>
            Weitere Angaben (Funktion, Telefon, Website)
            <input value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="off" />
          </label>
          {!analysis.date && <p className="muted small">Kein Datum in der Mail gefunden – heutiges Datum eingesetzt.</p>}

          <h4>
            {rows.length === 1 ? 'Produkt' : `${rows.length} Produkte`}
            {rows.length > 1 && (
              <span className="muted small" style={{ fontWeight: 400 }}>
                {' '}
                · {chosen.length} ausgewählt, davon {confirmedCount} glutenfrei bestätigt
              </span>
            )}
          </h4>
          {analysis.wholeRange && (
            <p className="notice-box">
              <strong>Aussage zum ganzen Sortiment:</strong> „{analysis.wholeRange}“
            </p>
          )}
          {compact && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={chosen.length === rows.length}
                onChange={(e) => setRows((rs) => rs.map((r) => ({ ...r, include: e.target.checked })))}
              />
              Alle auswählen
            </label>
          )}

          {rows.map((r, i) =>
            compact && !r.open ? (
              <div key={r.key} className="row" data-product-row style={{ alignItems: 'center', borderTop: '1px solid var(--ws-border)', paddingTop: 8 }}>
                <label className="checkbox" style={{ flex: 1 }}>
                  <input type="checkbox" checked={r.include} onChange={(e) => update(r.key, { include: e.target.checked })} />
                  <span>
                    {r.name || 'Unbenannt'}
                    <br />
                    <span className="small" style={{ color: r.unclear ? 'var(--ws-text-2)' : r.positive ? 'var(--ws-safe-fg)' : 'var(--ws-danger-fg)' }}>
                      {r.unclear ? 'unklar' : r.positive ? 'glutenfrei bestätigt' : 'nicht bestätigt'}
                      {r.target !== 'new' ? ' · schon in der Datenbank' : ' · neu'}
                    </span>
                  </span>
                </label>
                <button type="button" className="secondary" style={{ flex: '0 0 auto' }} onClick={() => update(r.key, { open: true })}>
                  Bearbeiten
                </button>
              </div>
            ) : (
              <div
                key={r.key}
                className="stack"
                data-product-row
                style={{ borderTop: i || compact ? '1px solid var(--ws-border)' : undefined, paddingTop: i || compact ? 12 : 0 }}
              >
                {rows.length > 1 && (
                  <label className="checkbox">
                    <input type="checkbox" checked={r.include} onChange={(e) => update(r.key, { include: e.target.checked })} />
                    <strong>{r.name || `Produkt ${i + 1}`} übernehmen</strong>
                  </label>
                )}
                {r.include && (
                  <>
                    {r.unclear && (
                      <p className="notice-box warn">Zu diesem Produkt steht keine eindeutige Aussage zu Gluten in der Mail. Bitte das Ergebnis selbst wählen.</p>
                    )}
                    {r.quote && <p className="notice-box">„{r.quote}“</p>}
                    <label>
                      Produkt
                      <input value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} />
                    </label>
                    <div className="row">
                      <label>
                        Marke
                        <input value={r.brand} onChange={(e) => update(r.key, { brand: e.target.value })} />
                      </label>
                      <label>
                        Barcode
                        <input inputMode="numeric" value={r.barcode} onChange={(e) => update(r.key, { barcode: e.target.value.replace(/\D/g, '') })} />
                      </label>
                    </div>
                    <div className="row">
                      <label>
                        Ergebnis
                        <select value={r.positive ? 'yes' : 'no'} onChange={(e) => update(r.key, { positive: e.target.value === 'yes', unclear: false })}>
                          <option value="yes">Glutenfrei bestätigt</option>
                          <option value="no">Nicht bestätigt / Spuren möglich</option>
                        </select>
                      </label>
                      <label>
                        In der Datenbank
                        <select value={r.target} onChange={(e) => update(r.key, { target: e.target.value })}>
                          {r.candidates.map((p) => (
                            <option key={p.id} value={p.id}>
                              Zu: {p.name ?? 'Unbenannt'}
                              {p.brand ? ` (${p.brand})` : ''}
                            </option>
                          ))}
                          <option value="new">Neues Produkt anlegen</option>
                        </select>
                      </label>
                    </div>
                    {r.candidates.find((p) => p.id === r.target) && (
                      <p className="small">
                        Bisher: <StatusBadge status={r.candidates.find((p) => p.id === r.target)!.status} />
                      </p>
                    )}
                  </>
                )}
                {compact && (
                  <button type="button" className="secondary" onClick={() => update(r.key, { open: false })}>
                    Zuklappen
                  </button>
                )}
              </div>
            ),
          )}
          <button
            type="button"
            className="secondary"
            onClick={() => setRows((rs) => [...rs, { ...toRow({ name: '', brand: company, barcode: '', verdict: 'yes', quote: null }), open: true }])}
          >
            Weiteres Produkt hinzufügen
          </button>

          <label>
            Notiz
            <textarea rows={2} value={mailNote} onChange={(e) => setMailNote(e.target.value)} />
          </label>
          <button className="primary" onClick={save} disabled={busy || !canSave}>
            <CheckIcon />{' '}
            {busy
              ? stage === 'lookup'
                ? 'Suche Zutaten und Foto beim Hersteller …'
                : 'Speichere …'
              : chosen.length > 1
                ? `${chosen.length} Produkte mit Bestätigung speichern`
                : 'Mit Bestätigung speichern'}
          </button>
          {error && <p className="error">{error}</p>}
          <button type="button" className="secondary" onClick={close} disabled={busy}>
            Abbrechen
          </button>
        </div>
      )}

      {analysis && input}
    </div>
  )
}
