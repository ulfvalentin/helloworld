import { track } from '../../lib/track'
import { useEffect, useRef, useState } from 'react'
import { CheckIcon, ClockIcon, CopyIcon, ImageUpIcon, MailIcon, UserPlusIcon, XIcon } from '../../components/icons'
import { StatusBadge } from '../../components/StatusBadge'
import { contactDomain } from '../../lib/contact'
import { lookupManufacturer } from '../../lib/manufacturer'
import { repository } from '../../lib/repository'
import { listPendingRelease } from '../../lib/approvals'
import { allProductsForRecheck, recheckAfterRules, statusLabel } from '../../lib/statusChanges'
import { isValidEan } from '../../lib/ean'
import { addRule } from '../../lib/rules'
import { EMPTY_INPUT, stripProduct } from '../../lib/runCheck'
import type { Product } from '../../types'
import { analyzeEmail, type EmailAnalysis, type MailProduct } from './analyzeEmail'
import { completeFromManufacturer } from './completeProduct'
import { parseEmail } from './parseEmail'
import { authWarning, INBOUND_ADDRESS, type InboxMail, inboxRaw, listInbox, listMyMails, mailStatusInfo, markInbox, markOpened, type MyMail } from './inbox'
import { COIN_RULES } from '../../lib/coins'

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
    // Nennt die Mail einen Barcode, darf nur ein Produkt mit genau diesem (oder noch ohne) Barcode ergänzt werden
    .filter((x) => !(p.barcode && x.barcode && x.barcode !== p.barcode))
    .filter((x) => (p.barcode && x.barcode === p.barcode) || score(x) >= 0.5)
    .sort((a, b) => score(b) - score(a))
    .slice(0, 5)
}

/** Betreff ohne „WG:/Fw:/AW:“-Ketten, damit die Liste lesbar bleibt. */
const cleanSubject = (s: string | null) => (s ?? '').replace(/^\s*((AW|RE|WG|FW|FWD|Antwort|\[External\])\s*:?\s*)+/i, '').trim() || '(ohne Betreff)'

/** Wer hat geantwortet? Firma bzw. Absender aus der weitergeleiteten Mail. */
function senderOf(m: InboxMail): string {
  try {
    const p = parseEmail(inboxRaw(m))
    return p.manufacturer || p.fromName || p.fromEmail || 'Unbekannter Absender'
  } catch {
    return 'Unbekannter Absender'
  }
}

/** Normale Nutzer: alle Mails, die sie weitergeleitet haben, mit Stand der Bearbeitung. */
function MyMails() {
  const [mails, setMails] = useState<MyMail[] | null | undefined>(undefined)
  const load = () => void listMyMails().then(setMails).catch(() => setMails(null))
  useEffect(load, [])
  if (mails === null) return null
  const done = (mails ?? []).filter((m) => m.status === 'erledigt').length
  return (
    <div className="card stack" data-section="my-mails">
      <h2 className="box-title">Deine E-Mails</h2>
      {mails === undefined ? (
        <p>Lade …</p>
      ) : mails.length === 0 ? (
        <p>Du hast noch keine Mail weitergeleitet. Für jede übernommene Hersteller-Mail gibt es {COIN_RULES.email} Coins.</p>
      ) : (
        <>
          <p className="small">
            {mails.length === 1 ? '1 Mail' : `${mails.length} Mails`} weitergeleitet, davon {done} übernommen.
          </p>
          <ul className="my-mail-list">
            {[...mails].sort((a, b) => Number(b.status === 'neu') - Number(a.status === 'neu')).map((m) => {
              const info = mailStatusInfo(m.status)
              return (
                <li key={m.id}>
                  <strong>{cleanSubject(m.subject)}</strong>
                  <span className="small">{formatDate(m.received_at)}</span>
                  <span className={`mail-status ${info.tone}`}>
                    {info.tone === 'ok' ? <CheckIcon size={18} /> : info.tone === 'off' ? <XIcon size={18} /> : <ClockIcon size={18} />} {info.label}
                  </span>
                  <span className="small">{info.hint}</span>
                </li>
              )
            })}
          </ul>
          <button type="button" onClick={load}>
            ↻ Aktualisieren
          </button>
        </>
      )}
    </div>
  )
}

/** Admins: Herstellerbestätigungen, die auf Freigabe warten. */
function PendingApprovals({ onOpen }: { onOpen: (p: Product) => void }) {
  const [list, setList] = useState<Product[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = () => void listPendingRelease().then(setList)
  useEffect(load, [])
  if (!list?.length) return null
  return (
    <div className="card stack" data-section="approvals">
      <h2 className="box-title">Zur Freigabe ({list.length})</h2>
      <p className="small">Neue Produkte ohne Gluten-Zutat. Erst nach der Freigabe gelten sie als „Sicher glutenfrei“.</p>
      <ul className="inbox-list">
        {list.map((p) => (
          <li key={p.id} className="approval-row">
            <span className="inbox-text">
              <strong>{[p.name, p.brand].filter(Boolean).join(' · ') || 'Produkt'}</strong>
              <small>{p.status_reasons.find((r) => /\((1c|1d)\)/.test(r)) ?? 'Neues Produkt, Überprüfung ausstehend'}</small>
            </span>
            <div className="row">
              <button
                type="button"
                className="primary"
                onClick={() =>
                  void repository
                    .releaseProduct(p.id)
                    .then(load)
                    .catch((e) => setError(e instanceof Error ? e.message : String(e)))
                }
              >
                Freigeben
              </button>
              <button type="button" onClick={() => onOpen(p)}>
                Ansehen
              </button>
            </div>
          </li>
        ))}
      </ul>
      {error && <p className="error">{error}</p>}
    </div>
  )
}

const today = () => new Date().toISOString().slice(0, 10)
const formatDate = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })

/** Ein Produkt in der Prüfung: Vorschlag aus der Mail plus Auswahl, wohin es in der Datenbank gehört. */
interface Row {
  key: number
  include: boolean
  name: string
  brand: string
  barcode: string
  positive: boolean
  unclear: boolean
  /** Bei unklarer Mail hat der Nutzer selbst entschieden (Anzeige „Du hast gewählt …“) */
  decided: boolean
  quote: string | null
  candidates: Product[]
  /** id eines vorhandenen Produkts oder „new“ */
  target: string
}

/** Eine Regel des Herstellers, bearbeitbar vor dem Speichern. */
interface ScopeRow {
  label: string
  verdict: 'yes' | 'no'
  kind: 'alle' | 'mono' | 'mischung'
  include: string
  exclude: string
  condition: string
  quote: string
  save: boolean
}

function toScopeRows(a: EmailAnalysis): ScopeRow[] {
  if (a.scopes.length)
    return a.scopes.map((s) => ({ label: s.label, verdict: s.verdict, kind: s.kind, include: s.includeTerms.join(', '), exclude: s.excludeTerms.join(', '), condition: s.condition, quote: s.quote ?? '', save: true }))
  return a.wholeRange ? [{ label: 'Ganzes Sortiment', verdict: 'yes', kind: 'alle', include: '', exclude: '', condition: '', quote: a.wholeRange, save: true }] : []
}

let rowKey = 0
const toRow = (p: MailProduct, candidates: Product[] = []): Row => ({
  key: ++rowKey,
  include: true,
  name: p.name,
  brand: p.brand,
  barcode: p.barcode,
  positive: p.verdict === 'yes',
  unclear: p.verdict === 'unclear',
  decided: false,
  quote: p.quote,
  candidates,
  target: candidates[0]?.id ?? 'new',
})


/**
 * E-Mails von Herstellern oder Händlern: weitergeleitete Mails aus dem Posteingang oder eingefügter Text / .eml.
 * Die KI erkennt alle Produkte mit ihrer Aussage zu Gluten; nach der Kontrolle landen sie mit der Bestätigung in
 * der Datenbank. Domain und E-Mail des Herstellers/Händlers werden am Produkt hinterlegt (für Rückfragen).
 */
export function EmailImport({
  onSaved,
  userEmail = null,
  onInboxChange,
  isAdmin = false,
}: {
  onSaved: (p: Product, notice?: string) => void
  userEmail?: string | null
  /** Posteingang hat sich geändert (Punkt auf der Startseite neu zählen) */
  onInboxChange?: () => void
  /** Nur Admins sehen den Posteingang und geben Bestätigungen frei */
  isAdmin?: boolean
}) {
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
  /** Aussage „ganzes Sortiment“ als Regel für alle Produkte des Herstellers hinterlegen */
  const [saveRange, setSaveRange] = useState(true)
  /** Hinweis nach dem Speichern von Regeln ohne einzelne Produkte */
  const [rulesNotice, setRulesNotice] = useState<string | null>(null)
  /** Ergebnis der Neubewertung aller Produkte nach neuen Regeln */
  const [recheck, setRecheck] = useState<Awaited<ReturnType<typeof recheckAfterRules>> | null>(null)
  /** Regeln des Herstellers für Teile seines Sortiments (bearbeitbar), werden beim Speichern hinterlegt */
  const [scopes, setScopes] = useState<ScopeRow[]>([])
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [contact, setContact] = useState('')
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState<'save' | 'lookup'>('save')
  const [saved, setSaved] = useState<{ product: Product; notice?: string }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Abschnitt 2 „Hersteller-E-Mail manuell hinzufügen“ aufgeklappt (ohne Datenbank immer) */
  const [manualOpen, setManualOpen] = useState(false)
  const [manualEmail, setManualEmail] = useState('')
  const [copied, setCopied] = useState(false)
  /** Rückfrage, bevor eine unklare Mail als „glutenfrei“ übernommen wird */
  const [confirmYes, setConfirmYes] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Nach dem Auslesen zum Ergebnis scrollen (auf dem Handy sonst außerhalb des Bildschirms)
  const result = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (analysis || saved) result.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }, [analysis, saved])

  const loadInbox = () => {
    setLoadingInbox(true)
    return listInbox()
      .catch(() => ({ ready: false, mails: [] }))
      .then((r) => {
        setInbox(r)
        onInboxChange?.()
      })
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
    setScopes(toScopeRows(a))
    setRows(withCandidates)
    setCompany(a.manufacturer)
    // Von Hand eingetragene Hersteller-Adresse geht vor (eingefügter Text enthält oft keinen Absender)
    const manual = mail ? '' : manualEmail.trim()
    setDomain((manual && contactDomain(manual)) || a.domain || '')
    setDate(a.date ?? today())
    setMailNote(`E-Mail${p.subject ? ` „${p.subject}“` : ''}${p.fromName ?? a.contactName ? ` von ${p.fromName ?? a.contactName}` : ''}`)
    setContactName(a.contactName)
    setContactEmail(manual || a.contactEmail)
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
    track('email_reviewed', { source: 'posteingang' })
    if (!mail.opened_at) {
      void markOpened(mail.id)
      setInbox((i) => i && { ...i, mails: i.mails.map((m) => (m.id === mail.id ? { ...m, opened_at: new Date().toISOString() } : m)) })
      onInboxChange?.()
    }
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
      setInbox((i) => i && { ...i, mails: i.mails.map((m) => (m.id === mail.id ? { ...m, status: 'verworfen' } : m)) })
      onInboxChange?.()
      if (fromInbox?.id === mail.id) close()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const chosen = rows.filter((r) => r.include)
  const canSave = chosen.length > 0 && chosen.every((r) => r.target !== 'new' || r.name.trim())
  // Der Speichern-Knopf erscheint erst, wenn nichts mehr fehlt (bei einem Produkt auch keine offene Aussage)
  const ready = canSave && !(rows.length === 1 && rows[0].unclear) && !(Boolean(analysis) && scopes.length > 0 && (analysis?.products.length ?? 0) === 0)

  /**
   * Regeln speichern und danach ALLE Produkte neu bewerten. Geänderte Einstufungen werden für Admins in der Datenbank
   * gekennzeichnet (bis sie das Produkt ansehen) und hier aufgelistet.
   */
  async function persistScopes(list: ScopeRow[], dom: string | null, strict: boolean) {
    const terms = (t: string) => t.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)
    const before = await allProductsForRecheck()
    let saved = 0
    for (const sc of list) {
      try {
        await addRule({
          rule: 'sortiment_glutenfrei',
          manufacturer: company.trim(),
          domain: dom,
          quote: sc.quote || analysis?.wholeRange || null,
          source_url: null,
          confirmed_at: date,
          scope: sc.label || null,
          scope_terms: terms(sc.include).length ? terms(sc.include) : null,
          exclude_terms: terms(sc.exclude).length ? terms(sc.exclude) : null,
          ingredient_kind: sc.kind === 'alle' ? null : sc.kind,
          verdict: sc.verdict,
        })
        saved++
      } catch (e) {
        if (strict) throw e
      }
    }
    if (saved > 0) {
      // Zusammenfassung der Regeln: erscheint bei allen Produkten des Herstellers als Hinweis für Admins
      const kindText = (k: ScopeRow['kind']) => (k === 'mono' ? ' · nur Produkte mit einer Zutat' : k === 'mischung' ? ' · nur Mischungen' : '')
      const summary = list
        .map(
          (sc) =>
            `• ${sc.label || 'Regel'}: ${sc.verdict === 'yes' ? 'glutenfrei (nur ohne glutenhaltige Zutat)' : 'NICHT glutenfrei (Spuren möglich / keine Zusage)'}${kindText(sc.kind)}${terms(sc.include).length ? ` · Wörter im Namen: ${terms(sc.include).join(', ')}` : ''}${terms(sc.exclude).length ? ` · Ausnahmen: ${terms(sc.exclude).join(', ')}` : ''}`,
        )
        .join('\n')
      setRecheck(
        await recheckAfterRules(before, `Neue Regeln von ${company.trim()}`, {
          maker: { manufacturer: company.trim(), domain: dom },
          mailId: fromInbox?.id ?? null,
          summary,
        }),
      )
    }
    return saved
  }

  /** Die Mail nennt nur Regeln (keine einzelnen Produkte): Admin bestätigt die Regeln, sie werden hinterlegt. */
  const rulesOnly = Boolean(analysis) && scopes.length > 0 && (analysis?.products.length ?? 0) === 0

  async function saveRulesOnly() {
    setBusy(true)
    setError(null)
    try {
      const dom = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '') || contactDomain(contactEmail, null)
      const chosenScopes = scopes.filter((x) => x.save)
      if (!company.trim()) throw new Error('Bitte unter „Angaben ändern“ den Hersteller eintragen.')
      await persistScopes(chosenScopes, dom, true)
      track('confirmation_saved', { products: 0, rules: chosenScopes.length, source: fromInbox ? 'posteingang' : 'manuell', ki: analysis?.source === 'ki' })
      if (fromInbox) {
        await markInbox(fromInbox.id, 'erledigt').catch(() => undefined)
        setInbox((i) => i && { ...i, mails: i.mails.map((m) => (m.id === fromInbox.id ? { ...m, status: 'erledigt' } : m)) })
        onInboxChange?.()
      }
      setRulesNotice(`${chosenScopes.length} ${chosenScopes.length === 1 ? 'Regel' : 'Regeln'} für ${company.trim()} gespeichert. Sie gelten ab sofort bei jedem Scan (6 Monate).`)
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    setStage('save')
    setError(null)
    const dom = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '') || contactDomain(contactEmail, null)
    const email = contactEmail.trim() || null
    try {
      const ids: { id: string; confirmations: Product['confirmations'] }[] = []
      // Zuerst prüfen: Barcode aus der Mail und Barcode des gewählten Produkts müssen übereinstimmen
      for (const r of chosen) {
        const code = r.barcode.trim()
        const target = r.candidates.find((c) => c.id === r.target)
        if (code && target?.barcode && target.barcode !== code)
          throw new Error(`Der Barcode in der Mail (${code}) passt nicht zu „${target.name}“ (${target.barcode}). Bitte „neu anlegen“ wählen oder den Barcode prüfen.`)
      }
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
        } else {
          // Vorhandenes Produkt ohne Barcode: die Nummer aus der Mail übernehmen (nur mit gültiger Prüfziffer)
          const code = r.barcode.trim()
          const existing = r.candidates.find((c) => c.id === id)
          if (code && isValidEan(code) && existing && !existing.barcode) await repository.saveProduct({ ...stripProduct(existing), barcode: code }, id)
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
      // Aussage über das ganze Sortiment: als Regel hinterlegen, damit sie bei künftigen Scans automatisch gilt
      if (isAdmin && saveRange && company.trim() && chosen.some((r) => r.positive)) {
        await persistScopes(scopes.filter((x) => x.save), dom, false)
      }
      track('confirmation_saved', { products: chosen.length, confirmed: chosen.filter((r) => r.positive).length, source: fromInbox ? 'posteingang' : 'manuell', ki: analysis?.source === 'ki' })
      if (fromInbox) {
        await markInbox(fromInbox.id, 'erledigt').catch(() => undefined)
        setInbox((i) => i && { ...i, mails: i.mails.map((m) => (m.id === fromInbox.id ? { ...m, status: 'erledigt' } : m)) })
        onInboxChange?.()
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

  /** Eingabe der Mail: vor dem Auslesen in Abschnitt 2, danach als „Ausgelesene E-Mail“ ganz unten. */
  const input = (
    <div className="stack" data-section="mail-input">
      {analysis && <h4>Text der Mail neu auslesen</h4>}
      {!analysis && (
        <label>
          E-Mail-Adresse des Herstellers
          <input
            type="email"
            inputMode="email"
            value={manualEmail}
            onChange={(e) => setManualEmail(e.target.value)}
            placeholder="z. B. service@hersteller.de"
            autoComplete="off"
          />
        </label>
      )}
      <label>
        {analysis ? 'Text der Mail' : 'Text der Antwort des Herstellers'}
        <textarea rows={analysis ? 12 : 8} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="Hier den Text der E-Mail einfügen …" />
      </label>
      <div className="photo-buttons">
        <button className={analysis ? 'photo-button secondary' : 'photo-button'} type="button" onClick={() => read(raw, fromInbox)} disabled={!raw.trim() || reading}>
          <MailIcon /> {reading ? 'Lese E-Mail …' : analysis ? 'Erneut auslesen' : 'E-Mail auslesen'}
        </button>
        {!analysis && (
          <label className="photo-button secondary">
            <ImageUpIcon /> Mail als Datei wählen
            <input type="file" accept=".eml,.txt,message/rfc822,text/plain" onChange={onFile} hidden />
          </label>
        )}
      </div>
    </div>
  )

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(INBOUND_ADDRESS)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      // Kopieren nicht erlaubt – die Adresse steht sichtbar da
    }
  }

  const warning = fromInbox ? authWarning(fromInbox.authentication ?? {}) : null
  const withInbox = inbox?.ready === true
  const showInbox = withInbox && isAdmin
  return (
    <div className="page stack" data-page="email-import">
      {!analysis && <h1>Via E-Mail verifizieren</h1>}

      {!analysis && rulesNotice && (
        <p className="notice-box" role="status">
          {rulesNotice}
        </p>
      )}
      {!analysis && recheck && (
        <div className="card stack" role="status" data-section="recheck">
          <h3>Alle Produkte neu geprüft</h3>
          <p>
            {recheck.checked} {recheck.checked === 1 ? 'Produkt' : 'Produkte'} geprüft. <strong>{recheck.changes.length}</strong>{' '}
            {recheck.changes.length === 1 ? 'Produkt' : 'Produkte'} {recheck.changes.length === 1 ? 'ist' : 'sind'} für Admins zum Prüfen markiert (alle Produkte des Herstellers und alle mit geänderter Einstufung), bei{' '}
            <strong>{recheck.changes.filter((c) => c.change.kind === 'aenderung').length}</strong> hat sich die Einstufung geändert. Jedes trägt einen Hinweis mit dieser Mail und der Zusammenfassung der Regeln.
          </p>
          {recheck.changes.length > 0 && (
            <ul className="inbox-list">
              {recheck.changes.map(({ product, change }) => (
                <li key={product.id}>
                  <button type="button" className="inbox-row" onClick={() => onSaved(product)}>
                    <span className="inbox-text">
                      <strong>{[product.name, product.brand].filter(Boolean).join(' · ') || 'Produkt'}</strong>
                      <small>
                        {change.kind === 'pruefen'
                          ? `Einstufung unverändert: ${statusLabel(change.new_status, change.new_pending)} – bitte prüfen`
                          : `${statusLabel(change.old_status, change.old_pending)} → ${statusLabel(change.new_status, change.new_pending)}`}
                      </small>
                    </span>
                    <span aria-hidden="true">›</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="text-button" onClick={() => setRecheck(null)}>
            Schließen
          </button>
        </div>
      )}

      {!analysis && isAdmin && <PendingApprovals onOpen={onSaved} />}

      {!analysis && showInbox && (
        <div className="card stack" data-section="inbox">
          <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 className="box-title">Posteingang</h2>
            <button type="button" onClick={() => void loadInbox()} disabled={loadingInbox} style={{ flex: '0 0 auto' }}>
              {loadingInbox ? 'Lade …' : '↻ Abrufen'}
            </button>
          </div>
          {inbox.mails.length === 0 ? (
            <p className="small">Noch keine weitergeleiteten Mails.</p>
          ) : (
            <>
              <p className="small">
                {inbox.mails.filter((m) => m.status === 'neu' && !m.opened_at).length > 0
                  ? `${inbox.mails.filter((m) => m.status === 'neu' && !m.opened_at).length} neue ${inbox.mails.filter((m) => m.status === 'neu' && !m.opened_at).length === 1 ? 'Mail' : 'Mails'} – zum Öffnen antippen`
                  : 'Alle eingegangenen Mails – zum Öffnen antippen'}
              </p>
              <ul className="inbox-list">
                {inbox.mails.map((m) => (
                  <li key={m.id}>
                    <button type="button" className={`inbox-row${m.opened_at || m.status !== 'neu' ? '' : ' unread'}`} onClick={() => openMail(m)} disabled={reading || busy}>
                      <span className={m.opened_at || m.status !== 'neu' ? 'read-dot' : 'new-dot'} aria-label={m.opened_at || m.status !== 'neu' ? 'gelesen' : 'neu'} />
                      <span className="inbox-text">
                        <strong>{senderOf(m)}</strong>
                        <span className="inbox-subject">{cleanSubject(m.subject)}</span>
                        <small>
                          {formatDate(m.received_at)}
                          {m.status === 'erledigt' ? ' · übernommen' : m.status === 'verworfen' ? ' · verworfen' : m.opened_at ? ' · angesehen' : ' · neu'}
                          {m.forwarded_by === null ? ' · Absender ohne Konto' : ''}
                          {m.attachments?.length ? ` · ${m.attachments.length} Anhang${m.attachments.length > 1 ? 'e' : ''}` : ''}
                        </small>
                      </span>
                      {reading && fromInbox?.id === m.id ? <span className="small">Lese …</span> : <span aria-hidden="true">›</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {!analysis && withInbox && (
        <div className="card stack" data-section="forward">
          <h2 className="box-title">{isAdmin ? '1. ' : ''}Herstellerbestätigung weiterleiten</h2>
          <p>{isAdmin ? 'Leite die Antwort des Herstellers weiter an:' : 'Hat dir ein Hersteller geantwortet? Leite die Mail an diese Adresse weiter:'}</p>
          <p className="inbound-address">
            {INBOUND_ADDRESS.split('@')[0]}
            <wbr />@{INBOUND_ADDRESS.split('@')[1]}
          </p>
          <button type="button" className="big-secondary" onClick={() => void copyAddress()}>
            <CopyIcon /> {copied ? 'Adresse kopiert' : 'Adresse kopieren'}
          </button>
          {!isAdmin && <p className="small">Weitergeleitete Mails prüft ein Admin und gibt die Bestätigung frei.</p>}
          <p className="small">
            <strong>Wichtig:</strong> Leite die Mail von der Adresse weiter, mit der du hier angemeldet bist{userEmail ? <> (<strong>{userEmail}</strong>)</> : ''}.
          </p>
          <details className="howto-details">
            <summary>So geht das Weiterleiten</summary>
            <ol className="howto">
              <li>Öffne in deinem E-Mail-Programm die Antwort des Herstellers.</li>
              <li>Tippe auf „Weiterleiten“.</li>
              <li>Als Empfänger „Wheat Shield“ wählen (oder die Adresse oben eintragen).</li>
              <li>Senden{isAdmin ? ' – die Mail erscheint nach kurzer Zeit oben im Posteingang' : ''}.</li>
            </ol>
            <a className="button" href="/wheatshield.vcf" download="Wheat Shield.vcf">
              <UserPlusIcon /> Adresse als Kontakt speichern
            </a>
          </details>
        </div>
      )}

      {!analysis && !isAdmin && <MyMails />}

      {!analysis && withInbox && isAdmin && <p className="or-divider">– oder –</p>}

      {!analysis && isAdmin && (
        <div className="card stack" data-section="manual">
          <h2 className="box-title">{withInbox ? '2. ' : ''}Hersteller-E-Mail manuell hinzufügen</h2>
          {withInbox && !manualOpen ? (
            <>
              <p className="small">Wenn du die Mail nicht weiterleiten kannst, kannst du ihren Text auch einfügen.</p>
              <button type="button" onClick={() => setManualOpen(true)}>
                Text der Mail einfügen
              </button>
            </>
          ) : (
            input
          )}
        </div>
      )}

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
        <div className="stack" ref={result} data-section="recognized">
          <button type="button" className="text-button back-link" onClick={close} disabled={busy}>
            ‹ Zurück
          </button>
          <h1>Antwort des Herstellers prüfen</h1>
          {fromInbox && (
            <p className="muted small">
              {fromInbox.subject ? `„${fromInbox.subject}“ · ` : ''}weitergeleitet am {formatDate(fromInbox.received_at)}
              {fromInbox.attachments?.length ? ` · Anhänge (noch nicht ausgewertet): ${fromInbox.attachments.map((a) => a.filename ?? 'ohne Namen').join(', ')}` : ''}
            </p>
          )}
          {warning && <p className="notice-box warn">{warning}</p>}

          <div className="card stack recognized-summary">
            <p className="lead">
              <strong>{company || 'Der Hersteller'}</strong> schreibt{date ? ` am ${formatDate(date)}` : ''}:
            </p>
            {rulesOnly ? (
              <p className="lead">
                <strong>Nicht alles ist glutenfrei, sondern nur unter Bedingungen.</strong> Daraus ergeben sich diese Regeln. Bitte prüfen, ändern und bestätigen:
              </p>
            ) : rows.length === 1 ? (
              <p className="lead">
                <strong>{rows[0].name || 'Das Produkt'}</strong>{' '}
                {rows[0].unclear ? (
                  <span>– keine eindeutige Aussage zu Gluten.</span>
                ) : rows[0].positive ? (
                  <span className="icon-green">ist glutenfrei.</span>
                ) : (
                  <span className="error">ist nicht sicher glutenfrei.</span>
                )}
              </p>
            ) : (
              <p className="lead">
                <strong>{rows.length} Produkte</strong>, davon {rows.filter((r) => r.positive).length} glutenfrei bestätigt.
              </p>
            )}
            {!rulesOnly && rows.length === 1 && rows[0].quote && <p className="notice-box">„{rows[0].quote}“</p>}
            {analysis.wholeRange && !rulesOnly && (
              <div className="notice-box stack">
                <strong>{analysis.scopes.length ? 'Regeln des Herstellers für sein Sortiment' : 'Für das ganze Sortiment'}</strong>
                <span>„{analysis.wholeRange}“</span>
              </div>
            )}
            {analysis.wholeRange && isAdmin && !rulesOnly && (
              <label className="check-row">
                <input type="checkbox" checked={saveRange} onChange={(e) => setSaveRange(e.target.checked)} />
                <span>Als Regeln für {company || 'diesen Hersteller'} merken (gelten 6 Monate und werden bei jedem späteren Scan geprüft)</span>
              </label>
            )}
            {isAdmin && rulesOnly && (
              <p className="small">Fehlt eine Regel aus der Mail? Unten mit „Regel hinzufügen“ ergänzen oder die Mail mit „Erneut auslesen“ noch einmal lesen lassen.</p>
            )}
            {analysis.wholeRange && isAdmin && (saveRange || rulesOnly) && scopes.map((sc, idx) => (
              <div key={idx} className="card stack sub" aria-label={`Regel ${sc.label}`}>
                <label className="check-row">
                  <input type="checkbox" checked={sc.save} onChange={(e) => setScopes((l) => l.map((x, k) => (k === idx ? { ...x, save: e.target.checked } : x)))} />
                  <strong>Diese Regel speichern</strong>
                </label>
                <label>
                  Der Hersteller sagt für diese Gruppe
                  <select value={sc.verdict} onChange={(e) => setScopes((l) => l.map((x, k) => (k === idx ? { ...x, verdict: e.target.value as 'yes' | 'no' } : x)))}>
                    <option value="yes">glutenfrei</option>
                    <option value="no">NICHT glutenfrei (Spuren möglich / keine Zusage)</option>
                  </select>
                </label>
                <p className={`rule-result ${sc.verdict === 'yes' ? 'ok' : 'bad'}`}>
                  {sc.verdict === 'yes'
                    ? `Ergebnis: ${sc.kind === 'mono' ? 'Produkte mit einer Zutat' : sc.kind === 'mischung' ? 'Mischungen' : 'Produkte'}${sc.include.trim() ? ` mit „${sc.include.trim()}“ im Namen` : ''} gelten als „Sicher glutenfrei“ – nur ohne glutenhaltige Zutat.`
                    : `Ergebnis: ${sc.kind === 'mono' ? 'Produkte mit einer Zutat' : sc.kind === 'mischung' ? 'Mischungen' : 'Produkte'}${sc.include.trim() ? ` mit „${sc.include.trim()}“ im Namen` : ''} gelten als „Gluten“ (Spuren möglich) – keine Zusage des Herstellers.`}
                </p>
                <label>
                  Bezeichnung der Gruppe
                  <input value={sc.label} onChange={(e) => setScopes((l) => l.map((x, k) => (k === idx ? { ...x, label: e.target.value } : x)))} autoComplete="off" placeholder="z. B. Gewürzmischungen" />
                </label>
                {sc.condition && <p className="small"><strong>Bedingung:</strong> {sc.condition}</p>}
                {sc.quote && <small>„{sc.quote}“</small>}
                <label>
                  Gilt für
                  <select value={sc.kind} onChange={(e) => setScopes((l) => l.map((x, k) => (k === idx ? { ...x, kind: e.target.value as ScopeRow['kind'] } : x)))}>
                    <option value="alle">alle Produkte der Gruppe</option>
                    <option value="mono">nur Produkte mit einer Zutat (Mono)</option>
                    <option value="mischung">nur Mischungen (mehrere Zutaten)</option>
                  </select>
                </label>
                <label>
                  Wörter im Produktnamen (leer = nicht eingeschränkt)
                  <input value={sc.include} onChange={(e) => setScopes((l) => l.map((x, k) => (k === idx ? { ...x, include: e.target.value } : x)))} autoComplete="off" placeholder="z. B. Bio, Gewürz" />
                </label>
                <label>
                  Ausnahmen (diese Produkte gelten nicht, durch Komma getrennt)
                  <textarea rows={2} value={sc.exclude} onChange={(e) => setScopes((l) => l.map((x, k) => (k === idx ? { ...x, exclude: e.target.value } : x)))} />
                </label>
                <small>{sc.verdict === 'yes' ? 'Immer: Nur ohne glutenhaltige Zutat. ' : ''}Gilt 6 Monate ab dem Datum der Mail. Bedingungen, die die App nicht prüfen kann (z. B. Werk, Charge), bitte als Ausnahme eintragen.</small>
              </div>
            ))}
            {isAdmin && (saveRange || rulesOnly) && (analysis.wholeRange || rulesOnly) && (
              <button
                type="button"
                onClick={() => setScopes((l) => [...l, { label: 'Neue Regel', verdict: 'yes', kind: 'alle', include: '', exclude: '', condition: '', quote: '', save: true }])}
              >
                + Regel hinzufügen
              </button>
            )}
            {!rulesOnly && rows.length === 1 && !rows[0].name.trim() && rows[0].target === 'new' && (
              <label>
                Welches Produkt? (z. B. Bio Haferflocken)
                <input value={rows[0].name} onChange={(e) => update(rows[0].key, { name: e.target.value })} />
              </label>
            )}
            {!rulesOnly && rows.length === 1 && rows[0].unclear && (
              <div className="stack">
                <p className="small">Lies bitte selbst nach – hier ist der Text der Mail:</p>
                <pre className="mail-text mail-inline">{analysis.parsed.body || raw}</pre>
                <p className="lead">
                  <strong>Was schreibt der Hersteller?</strong>
                </p>
                {confirmYes ? (
                  <div className="card stack" role="alertdialog" aria-label="Glutenfrei bestätigen">
                    <p className="lead">Steht in der Mail ausdrücklich „glutenfrei“?</p>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => {
                        setConfirmYes(false)
                        update(rows[0].key, { positive: true, unclear: false, decided: true })
                      }}
                    >
                      Ja
                    </button>
                    <button type="button" onClick={() => setConfirmYes(false)}>
                      Nein, nochmal lesen
                    </button>
                  </div>
                ) : (
                  <>
                    <button type="button" onClick={() => setConfirmYes(true)}>
                      Ist glutenfrei
                    </button>
                    <button type="button" onClick={() => update(rows[0].key, { positive: false, unclear: false, decided: true })}>
                      Nicht bestätigt oder Spuren möglich
                    </button>
                  </>
                )}
              </div>
            )}
            {rows.length === 1 && rows[0].decided && (
              <p className="lead">
                Du hast gewählt: <strong>{rows[0].positive ? 'Ist glutenfrei' : 'Nicht bestätigt oder Spuren möglich'}</strong>{' '}
                <button type="button" className="text-button" onClick={() => update(rows[0].key, { unclear: true, decided: false })}>
                  Ändern
                </button>
              </p>
            )}
            {rows.length === 1 && rows[0].target !== 'new' && (
              <p className="small">Wird beim vorhandenen Eintrag „{rows[0].candidates.find((c) => c.id === rows[0].target)?.name}“ ergänzt.</p>
            )}
            {(domain || contactEmail) && (
              <p className="small">
                Kontakt für Rückfragen: {[domain, contactEmail].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>

          {rows.length > 1 && (
            <div className="card stack">
              <label className="checkbox">
                <input type="checkbox" checked={chosen.length === rows.length} onChange={(e) => setRows((rs) => rs.map((r) => ({ ...r, include: e.target.checked })))} />
                Alle auswählen
              </label>
              {rows.map((r) => (
                <label key={r.key} className="checkbox" data-product-row style={{ borderTop: '1px solid var(--ws-border)', paddingTop: 8 }}>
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
              ))}
            </div>
          )}

          <details className="card details-card">
            <summary>Ganze E-Mail anzeigen</summary>
            <pre className="mail-text">{analysis.parsed.body || raw}</pre>
          </details>

          {rulesOnly && isAdmin && (
            <button className="primary" onClick={saveRulesOnly} disabled={busy || scopes.every((x) => !x.save)}>
              <CheckIcon /> {busy ? 'Speichere …' : `Stimmt – ${scopes.filter((x) => x.save).length === 1 ? 'Regel' : `${scopes.filter((x) => x.save).length} Regeln`} speichern`}
            </button>
          )}
          {ready && (
          <button className="primary" onClick={save} disabled={busy}>
            <CheckIcon />{' '}
            {busy
              ? stage === 'lookup'
                ? 'Suche Zutaten und Foto beim Hersteller …'
                : 'Speichere …'
              : chosen.length > 1
                ? `Stimmt – ${chosen.length} Produkte speichern`
                : 'Stimmt – speichern'}
          </button>
          )}
          {error && <p className="error">{error}</p>}
          <button type="button" onClick={close} disabled={busy}>
            {fromInbox ? 'Später prüfen' : 'Nicht speichern'}
          </button>


          <details className="card details-card">
            <summary>Angaben ändern</summary>
            <div className="stack" style={{ marginTop: 12 }}>
              {analysis.source === 'regeln' && !rulesOnly && (
                <p className="small">Automatische Auswertung nicht verfügbar – bitte selbst prüfen. Weitere Produkte unten hinzufügen.</p>
              )}
              <h4>Hersteller / Händler</h4>
              <label>
                Firma
                <input value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="off" />
              </label>
              <label>
                Internetseite des Herstellers
                <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="beispiel.de" autoComplete="off" inputMode="url" />
              </label>
              <label>
                E-Mail für Rückfragen
                <input type="email" inputMode="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} autoComplete="off" />
              </label>
              <label>
                Datum der Antwort
                <input type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              {!analysis.date && <p className="muted small">Kein Datum in der Mail gefunden – heutiges Datum eingesetzt.</p>}
              <label>
                Ansprechpartner
                <input value={contactName} onChange={(e) => setContactName(e.target.value)} autoComplete="off" />
              </label>
              <label>
                Weitere Angaben (Funktion, Telefon)
                <input value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="off" />
              </label>

              {rows.map((r, i) => (
                <div key={r.key} className="stack" style={{ borderTop: '1px solid var(--ws-border)', paddingTop: 12 }}>
                  <h4>{rows.length > 1 ? `Produkt ${i + 1}` : 'Produkt'}</h4>
                  {r.quote && rows.length > 1 && <p className="notice-box">„{r.quote}“</p>}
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
                      {r.barcode && !isValidEan(r.barcode) && <small className="error">Prüfziffer stimmt nicht – Nummer bitte kontrollieren.</small>}
                    </label>
                  </div>
                  <label>
                    Ergebnis
                    <select value={r.positive ? 'yes' : 'no'} onChange={(e) => update(r.key, { positive: e.target.value === 'yes', unclear: false, decided: r.unclear || r.decided })}>
                      <option value="yes">Glutenfrei bestätigt</option>
                      <option value="no">Nicht bestätigt / Spuren möglich</option>
                    </select>
                  </label>
                  {r.candidates.length > 0 && (
                    <label>
                      Ist das ein Produkt aus der Datenbank?
                      <select value={r.target} onChange={(e) => update(r.key, { target: e.target.value })}>
                        {r.candidates.map((p) => (
                          <option key={p.id} value={p.id}>
                            Ja: {p.name ?? 'Unbenannt'}
                            {p.brand ? ` (${p.brand})` : ''}
                          </option>
                        ))}
                        <option value="new">Nein, neu anlegen</option>
                      </select>
                    </label>
                  )}
                  {r.candidates.find((p) => p.id === r.target) && (
                    <p className="small">
                      Bisher: <StatusBadge status={r.candidates.find((p) => p.id === r.target)!.status} />
                    </p>
                  )}
                </div>
              ))}
              <button type="button" onClick={() => setRows((rs) => [...rs, toRow({ name: '', brand: company, barcode: '', verdict: 'yes', quote: null })])}>
                Weiteres Produkt hinzufügen
              </button>
              <label>
                Notiz
                <textarea rows={2} value={mailNote} onChange={(e) => setMailNote(e.target.value)} />
              </label>
              {input}
            </div>
          </details>
          {fromInbox &&
            (confirmDelete ? (
              <div className="card stack" role="alertdialog" aria-label="Mail löschen">
                <p>
                  <strong>Mail wirklich löschen?</strong> Sie verschwindet aus dem Posteingang.
                </p>
                <button type="button" onClick={() => setConfirmDelete(false)}>
                  Abbrechen
                </button>
                <button type="button" className="text-button danger-link" onClick={() => void discard(fromInbox)}>
                  Löschen
                </button>
              </div>
            ) : (
              <button type="button" className="text-button danger-link" onClick={() => setConfirmDelete(true)} disabled={busy}>
                Mail aus dem Posteingang löschen
              </button>
            ))}
        </div>
      )}

    </div>
  )
}
