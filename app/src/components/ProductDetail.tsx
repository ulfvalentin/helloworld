import { track } from '../lib/track'
import { addRule, deleteRule, ruleDiagnostics, ruleFor, rangeRuleFor, rulesFor, useRulesVersion } from '../lib/rules'
import { supabase } from '../lib/supabase'
import { rejectConfirmation } from '../lib/approvals'
import { decideFindings, undecidedFinding } from '../lib/findings'
import { hostOf } from '../lib/contact'
import { useEffect, useMemo, useState } from 'react'
import { listProductPhotos, type ProductPhoto } from '../lib/photos'
import { completeFromManufacturer } from '../features/email-import/completeProduct'
import { CONFIRMATION_VALID_MONTHS, classify, oatNote } from '../lib/classify'
import { contactDomain } from '../lib/contact'
import { formatDate, infoAge } from '../lib/infoAge'
import { lookupManufacturer } from '../lib/manufacturer'
import { repository } from '../lib/repository'
import { saveProductWebsite } from '../lib/siteCheck'
import { addNote, listNotes, markNoteDone, markNotesSeen, type ProductNote } from '../lib/notes'
import { markReviewed } from '../lib/review'
import { listUnseenChanges, markChangeSeen, recheckAround, type StatusChange, statusLabel } from '../lib/statusChanges'
import type { ManufacturerConfirmation, Product } from '../types'
import { CheckIcon, ExternalLinkIcon, XIcon } from './icons'
import { LinkedText } from './LinkedText'
import { germanDates, Verdict } from './Verdict'
import { siteLabel } from '../features/scan-page/ProductSummary'

export function ProductDetail({
  product,
  onChange,
  onEdit,
  onBack,
  onRescan,
  onDeleted,
  notice,
  isAdmin = false,
  onOpenEmail,
  onReviewChange,
}: {
  product: Product
  onChange: (p: Product) => void
  onEdit: () => void
  onBack: () => void
  /** Führt zum Scan-Bildschirm, um das Produkt neu zu prüfen */
  onRescan: () => void
  /** Nach dem Löschen des Eintrags */
  onDeleted: () => void
  /** Hinweis nach dem Speichern (z. B. was von der Herstellerseite ergänzt wurde) */
  notice?: string | null
  /** Admins dürfen Bestätigungen freigeben und Hersteller-Regeln anlegen */
  isAdmin?: boolean
  /** zur E-Mail-Seite (Weiterleiten ist der einfachere Weg für Herstellerantworten) */
  onOpenEmail?: () => void
  /** Kontrolle oder Anmerkungen haben sich geändert (Zähler neu laden) */
  onReviewChange?: () => void
}) {
  // Begründung mit den gefundenen Wörtern aus den gespeicherten Angaben neu berechnen
  const rulesVersion = useRulesVersion()
  const result = useMemo(
    () =>
      classify({
        ...rulesFor(product),
        ingredientsText: product.ingredients_text,
        labelText: product.label_text,
        certifiedLabel: product.certified_label,
        confirmations: product.confirmations,
        releasedAt: product.released_at,
        checkedAt: (product.info_updated_at ?? product.released_at ?? product.updated_at)?.slice(0, 10) ?? null,
      }),
    [product, rulesVersion],
  )
  const validUntil = result.confirmationValidUntil
  const age = infoAge(product)
  const [searching, setSearching] = useState(false)
  const [searchNotice, setSearchNotice] = useState<string | null>(null)
  const missing = !product.ingredients_text || !product.image_url
  const reach = productContact(product)

  /** Herstellerseite (bei Bedarf Händlerseiten) nach fehlenden Zutaten und Foto durchsuchen */
  async function search() {
    setSearching(true)
    setSearchNotice(null)
    try {
      const done = await completeFromManufacturer({ repository, lookupManufacturer }, product.id)
      if (done.product) onChange(done.product)
      setSearchNotice(done.notice)
    } catch (e) {
      setSearchNotice(e instanceof Error ? e.message : String(e))
    } finally {
      setSearching(false)
    }
  }
  const oat = result.status !== 'contains_gluten' ? oatNote(product.name, product.ingredients_text) : null
  const site = product.source_url ?? (reach.domain ? `https://${reach.domain}` : null)
  const [formOpen, setFormOpen] = useState(false)
  useEffect(() => track('product_viewed', { status: result.status }), [product.id])
  // Ein Admin hat das Produkt angesehen: „Neu“ und offene Anmerkungen gelten als gesehen, die Hinweise verschwinden
  const [change, setChange] = useState<StatusChange | null>(null)
  useEffect(() => {
    if (!isAdmin) return
    void (async () => {
      // Hat sich die Einstufung durch neue Regeln geändert? Hinweis zeigen, danach als gesehen markieren
      const found = (await listUnseenChanges().catch(() => new Map<string, StatusChange>())).get(product.id) ?? null
      if (found) {
        setChange(found)
        await markChangeSeen(product.id).catch(() => undefined)
      }
      if (product.reviewed_at === null) await markReviewed(product.id).catch(() => undefined)
      await markNotesSeen(product.id).catch(() => undefined)
      onReviewChange?.()
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id, isAdmin])
  return (
    <div className="stack" data-page="product">
      <button type="button" className="text-button back-link" onClick={onBack}>
        ‹ Zurück
      </button>
      <Verdict
        result={result}
        certified={product.certified_label}
        head={
          <div className="product-head">
            {product.image_url ? <img src={product.image_url} alt="" /> : <span className="product-thumb placeholder">{(product.name ?? '?').charAt(0).toUpperCase()}</span>}
            <span>
              <strong>{product.name ?? 'Unbenanntes Produkt'}</strong>
              {product.brand && <small>{product.brand}</small>}
            </span>
          </div>
        }
        alert={
          age.stale ? (
            <>
              <strong>Angaben älter als {CONFIRMATION_VALID_MONTHS} Monate</strong> (vom {formatDate(age.date)}) – Rezepturen ändern sich.{' '}
              {isAdmin ? 'Bitte neu prüfen.' : 'Ein Admin prüft sie erneut. Du kannst unten eine Anmerkung hinterlassen.'}
            </>
          ) : null
        }
      >
        <SourcesCard product={product} isAdmin={isAdmin} />
        {oat && <p className="notice-box warn">{oat}</p>}
        {age.stale && isAdmin && (
          <button type="button" className={reach.email ? 'big-secondary' : 'primary'} onClick={onRescan}>
            Jetzt neu prüfen
          </button>
        )}
      </Verdict>

      {(searchNotice ?? notice) && (
        <p className="notice-box" role="status">
          {searchNotice ?? notice}
        </p>
      )}

      {isAdmin && change && (
        <div className="card stack review-card" role="status">
          <h3>{change.kind === 'pruefen' ? 'Neue Regeln des Herstellers: bitte prüfen' : 'Einstufung geändert'}</h3>
          <p>
            {change.kind === 'pruefen' ? (
              <>
                Einstufung unverändert: <strong>{statusLabel(change.new_status, change.new_pending)}</strong>
              </>
            ) : (
              <>
                <strong>{statusLabel(change.old_status, change.old_pending)}</strong> → <strong>{statusLabel(change.new_status, change.new_pending)}</strong>
              </>
            )}
          </p>
          <p className="small">Grund: {change.reason}.</p>
          {change.summary && (
            <div className="notice-box stack">
              <strong>Regeln aus der Mail</strong>
              <span style={{ whiteSpace: 'pre-line' }}>{change.summary}</span>
            </div>
          )}
          <ChangeMail mailId={change.mail_id ?? null} />
          <RuleChecks product={product} />
          <p className="small">Prüfe, ob die Einstufung stimmt. Der Hinweis ist danach überall weg.</p>
        </div>
      )}

      {isAdmin && product.reviewed_at === null && (
        <div className="card stack review-card" role="status">
          <h3>Neu in der Datenbank</h3>
          <p>Dieses Produkt war noch nicht kontrolliert. Du hast es jetzt angesehen – der Hinweis ist danach überall weg. Korrigieren kannst du unten unter „Bearbeiten“.</p>
        </div>
      )}

      {isAdmin && <NotesCard productId={product.id} isAdmin onChange={onReviewChange} />}

      {isAdmin && <ReleaseCard product={product} onChange={onChange} />}

      {isAdmin && <DeclareCard product={product} onChange={onChange} />}

      {isAdmin && <WebsiteFindingCard product={product} onChange={onChange} />}

      {(site || reach.email || isAdmin) && (
        <div className="card stack" aria-label="Hersteller">
          <h3>Hersteller</h3>
          {site && (
            <a className="contact-row" href={site} target="_blank" rel="noreferrer">
              <span className="contact-label">Website</span>
              <span className="link">{product.source_url ? siteLabel(product.source_url) : reach.domain} ↗</span>
            </a>
          )}
          {isAdmin && <WebsiteEditor product={product} onChange={onChange} />}
          {reach.email && (
            <a className="contact-row" href={`mailto:${reach.email}`}>
              <span className="contact-label">E-Mail</span>
              <span className="link">{reach.email}</span>
            </a>
          )}
          {reach.email && result.status !== 'contains_gluten' && (
            <a className={age.stale ? 'button primary-link' : 'button'} href={inquiryLink(reach.email, product)} onClick={() => track('manufacturer_inquiry', { status: result.status })}>
              Beim Hersteller nachfragen
            </a>
          )}
          {(result.status === 'unknown' || result.status === 'renew_gluten_free') && (
            <p className="small">Für „Sicher glutenfrei“ den Hersteller fragen – eine Bestätigung gilt {CONFIRMATION_VALID_MONTHS} Monate.</p>
          )}
        </div>
      )}

      <div className="card stack">
        <h3>Herstellerbestätigungen</h3>
        {validUntil && <p className="small">Letzte Bestätigung gilt bis {germanDates(validUntil)}.</p>}
        {product.confirmations.length === 0 ? (
          <p>Noch keine Antwort vom Hersteller.</p>
        ) : (
          <ul className="confirmations">
            {product.confirmations.map((c) => (
              <li key={c.id}>
                <strong>{germanDates(c.confirmed_at)}</strong> –{' '}
                {c.confirms_gluten_free ? (
                  <span className="inline-status ok">
                    <CheckIcon /> glutenfrei bestätigt
                  </span>
                ) : (
                  <span className="inline-status bad">
                    <XIcon /> nicht bestätigt
                  </span>
                )}
                <ContactLine c={c} />
                {c.note && <div className="small"><LinkedText text={c.note} /></div>}
              </li>
            ))}
          </ul>
        )}
        {!isAdmin ? null : formOpen ? (
          <ConfirmationForm productId={product.id} onSaved={(p) => { setFormOpen(false); onChange(p) }} />
        ) : (
          <>
            {onOpenEmail && (
              <p className="small">
                Einfacher: Mail des Herstellers weiterleiten –{' '}
                <button type="button" className="inline-link" onClick={onOpenEmail}>
                  zur E-Mail-Seite
                </button>
              </p>
            )}
            <button type="button" className="big-secondary" onClick={() => setFormOpen(true)}>
              Herstellerantwort eintragen
            </button>
          </>
        )}
      </div>

      <ScanPhotos productId={product.id} />
      {!isAdmin && <NotesCard productId={product.id} isAdmin={false} onChange={onReviewChange} />}
      {isAdmin && <RuleCard product={product} isAdmin={isAdmin} />}

      {isAdmin ? (
      <div className="card stack" aria-label="Bearbeiten">
        <h3>Bearbeiten</h3>
        <p className="small">
          {product.barcode ? `Barcode ${product.barcode}` : `Angaben vom ${formatDate(age.date)}`}
        </p>
        <button type="button" onClick={onEdit}>
          Angaben bearbeiten
        </button>
        {missing && (
          <button type="button" onClick={search} disabled={searching}>
            {searching ? 'Suche läuft …' : `${!product.ingredients_text ? 'Zutaten' : 'Foto'}${!product.ingredients_text && !product.image_url ? ' und Foto' : ''} online suchen`}
          </button>
        )}
        <DeleteProduct product={product} onDeleted={onDeleted} />
      </div>
      ) : (
        product.barcode && <p className="small">Barcode {product.barcode}</p>
      )}
    </div>
  )
}

/** Anmerkungen zu einem Produkt: Jeder schreibt, Admins lesen und schließen ab, andere sehen ihre eigenen. */
function NotesCard({ productId, isAdmin, onChange }: { productId: string; isAdmin: boolean; onChange?: () => void }) {
  const [notes, setNotes] = useState<ProductNote[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = () => void listNotes(productId).then(setNotes)
  useEffect(load, [productId])
  async function send() {
    setBusy(true)
    setError(null)
    try {
      await addNote(productId, text)
      track('note_added', {})
      setText('')
      setSent(true)
      load()
      onChange?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const open = notes.filter((n) => n.status === 'neu')
  return (
    <div className="card stack" aria-label="Anmerkungen">
      <h3>{isAdmin ? `Anmerkungen${open.length ? ` (${open.length} offen)` : ''}` : 'Anmerkung für die Admins'}</h3>
      {!isAdmin && <p className="small">Ein Admin liest es und korrigiert das Produkt.</p>}
      {notes.length > 0 && (
        <ul className="note-list">
          {notes.map((n) => (
            <li key={n.id} className={n.status === 'erledigt' ? 'done' : ''}>
              <p>{n.note}</p>
              <small>
                {isAdmin ? `${n.author_email?.split('@')[0] ?? 'Nutzer'} · ` : ''}
                {formatDate(n.created_at.slice(0, 10))}
                {n.status === 'erledigt' ? ' · erledigt' : ''}
              </small>
              {isAdmin && n.status === 'neu' && (
                <button
                  type="button"
                  className="text-button"
                  onClick={async () => {
                    await markNoteDone(n.id).catch((e) => alert(e instanceof Error ? e.message : String(e)))
                    load()
                    onChange?.()
                  }}
                >
                  Erledigt
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!isAdmin && !writing && !sent ? (
        <button type="button" className="big-secondary" onClick={() => setWriting(true)}>
          Etwas stimmt nicht? Melden
        </button>
      ) : (
        <>
          {!sent && (
            <label>
              {isAdmin ? 'Eigene Anmerkung' : 'Deine Anmerkung'}
              <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="z. B. Die Zutatenliste auf der Packung ist anders." autoFocus={!isAdmin} />
            </label>
          )}
          {!sent && (
            <button type="button" className="big-secondary" onClick={send} disabled={busy || !text.trim()}>
              {busy ? 'Sende …' : text.trim() ? 'Anmerkung senden' : 'Erst etwas aufschreiben, dann senden'}
            </button>
          )}
        </>
      )}
      {sent && (
        <p className="notice-box" role="status">
          Danke – die Admins lesen das.{' '}
          <button type="button" className="inline-link" onClick={() => { setSent(false); setWriting(true) }}>
            Noch eine Anmerkung
          </button>
        </p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

/**
 * Hersteller-Regel: z. B. „Wir weisen Spuren immer aus“ (FAQ). Dann gelten alle Produkte des Herstellers ohne
 * Spurenhinweis als sicher glutenfrei. Alle sehen eine bestehende Regel, nur Admins legen sie an oder entfernen sie.
 */
function RuleCard({ product, isAdmin }: { product: Product; isAdmin: boolean }) {
  useRulesVersion()
  const rule = ruleFor(product)
  const range = rangeRuleFor(product)
  const [open, setOpen] = useState(false)
  const [manufacturer, setManufacturer] = useState(product.brand ?? '')
  const [domain, setDomain] = useState(product.contact_domain ?? (product.source_url ? (hostOf(product.source_url) ?? '') : ''))
  const [quote, setQuote] = useState('')
  const [source, setSource] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<Awaited<ReturnType<typeof recheckAround>> | null>(null)
  // Regel ändern und danach alle Produkte der Datenbank neu bewerten; geänderte Einstufungen sind für Admins gekennzeichnet
  const change = async (reason: string, action: () => Promise<void>) => {
    setError(null)
    try {
      setInfo(await recheckAround(reason, action))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const summary = info && (
    <p className="notice-box" role="status">
      Alle Produkte neu geprüft: {info.checked}, bei <strong>{info.changes.length}</strong> hat sich die Einstufung geändert
      {info.changes.length > 0 ? ` (${info.changes.slice(0, 5).map((c) => c.product.name ?? 'Produkt').join(', ')}${info.changes.length > 5 ? ' …' : ''}). In der Datenbank sind sie gekennzeichnet.` : '.'}
    </p>
  )
  if (range && !rule)
    return (
      <div className="card stack" aria-label="Hersteller-Aussage zum Sortiment">
        <h3>Aussage von {range.manufacturer}</h3>
        <p>Der Hersteller hat am {formatDate(range.confirmed_at ?? '')} für sein ganzes Sortiment Glutenfreiheit bestätigt. Sie gilt 6 Monate.</p>
        {range.quote && <p className="notice-box">„{range.quote}“</p>}
        {isAdmin && (
          <button type="button" className="text-button" onClick={() => void change(`Regel von ${range.manufacturer} entfernt`, () => deleteRule(range.id))}>
            Aussage entfernen
          </button>
        )}
        {summary}
        {error && <p className="error">{error}</p>}
      </div>
    )
  if (rule)
    return (
      <div className="card stack" aria-label="Hersteller-Regel">
        <h3>Regel für {rule.manufacturer}</h3>
        <p>Der Hersteller weist Spuren immer aus. Produkte ohne Spurenhinweis gelten deshalb als sicher glutenfrei.</p>
        {rule.quote && <p className="notice-box">„{rule.quote}“</p>}
        {rule.source_url && (
          <a href={rule.source_url} target="_blank" rel="noreferrer" className="site-link">
            Quelle ansehen
          </a>
        )}
        {isAdmin && (
          <button type="button" className="text-button" onClick={() => void change(`Regel von ${rule.manufacturer} entfernt`, () => deleteRule(rule.id))}>
            Regel entfernen
          </button>
        )}
        {summary}
        {error && <p className="error">{error}</p>}
      </div>
    )
  if (!isAdmin) return null
  return (
    <div className="card stack" aria-label="Hersteller-Regel anlegen">
      <h3>Hersteller-Regel (nur Admins)</h3>
      {!open ? (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Hersteller weist Spuren immer aus …
          </button>
          {summary}
          {error && <p className="error">{error}</p>}
        </>
      ) : (
        <>
          <p className="small">
            Gilt für alle Produkte dieses Herstellers: ohne glutenhaltige Zutaten und ohne Spurenhinweis → „Sicher glutenfrei lt. Hersteller“.
          </p>
          <label>
            Hersteller / Marke
            <input value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} />
          </label>
          <label>
            Internetseite (Domain)
            <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="hersteller.de" />
          </label>
          <label>
            Aussage des Herstellers (wörtlich)
            <textarea rows={3} value={quote} onChange={(e) => setQuote(e.target.value)} placeholder="z. B. „Spuren von Allergenen kennzeichnen wir immer.“" />
          </label>
          <label>
            Link zur Quelle (z. B. FAQ-Seite)
            <input value={source} onChange={(e) => setSource(e.target.value)} inputMode="url" />
          </label>
          <button
            type="button"
            className="primary"
            disabled={!manufacturer.trim() || !quote.trim()}
            onClick={() =>
              void change(`Neue Regel von ${manufacturer.trim()}`, () =>
                addRule({
                  manufacturer: manufacturer.trim(),
                  domain: domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '') || null,
                  quote: quote.trim(),
                  source_url: source.trim() || null,
                }),
              ).then(() => setOpen(false))
            }
          >
            Regel speichern
          </button>
          {summary}
          {error && <p className="error">{error}</p>}
        </>
      )}
    </div>
  )
}

/** Alle beim Prüfen gespeicherten Fotos des Produkts (antippen öffnet das Foto groß). */
function ScanPhotos({ productId }: { productId: string }) {
  const [photos, setPhotos] = useState<ProductPhoto[] | null>(null)
  useEffect(() => {
    let live = true
    listProductPhotos(productId)
      .then((p) => live && setPhotos(p))
      .catch(() => live && setPhotos([]))
    return () => {
      live = false
    }
  }, [productId])
  if (!photos?.length) return null
  return (
    <div className="card stack" aria-label="Fotos vom Scan">
      <h3>Fotos vom Scan ({photos.length})</h3>
      <div className="photo-grid">
        {photos.map((p) =>
          p.url ? (
            <a key={p.id} href={p.url} target="_blank" rel="noreferrer">
              <img src={p.url} alt={`Foto vom ${formatDate(p.created_at)}`} loading="lazy" />
            </a>
          ) : null,
        )}
      </div>
      <p className="small">Zuletzt fotografiert am {formatDate(photos[0].created_at)}.</p>
    </div>
  )
}

/** Wen man zu diesem Produkt fragt: am Produkt hinterlegt, sonst aus der neuesten Bestätigung mit E-Mail. */
export function productContact(p: Pick<Product, 'contact_domain' | 'contact_email' | 'confirmations'>): { domain: string | null; email: string | null } {
  const c = p.confirmations.find((x) => x.contact_email || x.contact_domain)
  const email = p.contact_email || c?.contact_email || null
  return { domain: p.contact_domain || c?.contact_domain || contactDomain(email), email }
}

/** Fertige Anfrage-Mail an den Hersteller (öffnet das Mailprogramm). */
export function inquiryLink(email: string, p: Pick<Product, 'name' | 'brand' | 'barcode'>): string {
  const what = [p.brand, p.name].filter(Boolean).join(' ') || 'Ihr Produkt'
  const subject = `Anfrage Glutenfreiheit: ${what}`
  const body = [
    'Guten Tag,',
    '',
    `können Sie uns bitte bestätigen, ob das Produkt „${what}“${p.barcode ? ` (EAN ${p.barcode})` : ''} weiterhin glutenfrei ist – auch ohne Spuren durch Kreuzkontamination in der Herstellung?`,
    '',
    'Vielen Dank und freundliche Grüße',
  ].join('\n')
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

/** Ansprechpartner, E-Mail (anklickbar) und weitere Angaben einer Bestätigung. */
function ContactLine({ c }: { c: ManufacturerConfirmation }) {
  const parts = [
    c.contact_name,
    c.contact_email && <a key="m" href={`mailto:${c.contact_email}`}>{c.contact_email}</a>,
    c.contact,
  ].filter(Boolean)
  if (parts.length === 0) return null
  return (
    <span className="muted">
      {parts.map((p, i) => (
        <span key={i}>
          {' · '}
          {p}
        </span>
      ))}
    </span>
  )
}

/** Grauer Button ganz unten; erst nach einer Rückfrage wird gelöscht. */
function DeleteProduct({ product, onDeleted }: { product: Product; onDeleted: () => void }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function remove() {
    setBusy(true)
    setError(null)
    try {
      await repository.deleteProduct(product.id)
      onDeleted()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  if (!asking)
    return (
      <button type="button" className="text-button danger-link" onClick={() => setAsking(true)}>
        Eintrag löschen
      </button>
    )
  return (
    <div className="card stack" role="alertdialog" aria-label="Eintrag löschen">
      <p>
        <strong>Wirklich löschen?</strong> „{product.name ?? 'Unbenanntes Produkt'}“ mit allen Herstellerbestätigungen. Das lässt sich nicht rückgängig machen.
      </p>
      <button type="button" className="delete-button" onClick={remove} disabled={busy}>
        {busy ? 'Lösche …' : 'Endgültig löschen'}
      </button>
      <button type="button" className="text-button" onClick={() => setAsking(false)} disabled={busy}>
        Abbrechen
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

function ConfirmationForm({ productId, onSaved }: { productId: string; onSaved: (p: Product) => void }) {
  const today = new Date().toISOString().slice(0, 10)
  const [confirmedAt, setConfirmedAt] = useState(today)
  const [positive, setPositive] = useState(true)
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [contact, setContact] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    try {
      const p = await repository.addConfirmation(productId, {
        confirmed_at: confirmedAt,
        confirms_gluten_free: positive,
        contact_name: contactName.trim() || null,
        contact_email: contactEmail.trim() || null,
        contact_domain: contactDomain(contactEmail),
        contact: contact.trim() || null,
        note: note || null,
      })
      if (contactEmail.trim()) await repository.setContact(productId, { contact_domain: contactDomain(contactEmail), contact_email: contactEmail.trim() })
      setContactName('')
      setContactEmail('')
      setContact('')
      setNote('')
      onSaved(p)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <form className="stack sub" onSubmit={submit}>
      <h4>Neue Antwort vom Hersteller</h4>
      <div className="row">
        <label>
          Datum der Antwort
          <input type="date" max={today} required value={confirmedAt} onChange={(e) => setConfirmedAt(e.target.value)} />
        </label>
        <label>
          Ergebnis
          <select value={positive ? 'yes' : 'no'} onChange={(e) => setPositive(e.target.value === 'yes')}>
            <option value="yes">Glutenfrei bestätigt</option>
            <option value="no">Nicht bestätigt / Spuren möglich</option>
          </select>
        </label>
      </div>
      <label>
        Ansprechpartner
        <input value={contactName} onChange={(e) => setContactName(e.target.value)} autoComplete="off" />
      </label>
      <label>
        E-Mail-Adresse
        <input type="email" inputMode="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} autoComplete="off" />
      </label>
      <label>
        Weitere Angaben (Funktion, Telefon)
        <input value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="off" />
      </label>
      <label>
        Notiz / Wortlaut der Antwort
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button className="primary">Bestätigung speichern</button>
      {error && <p className="error">{error}</p>}
    </form>
  )
}

/** Admins: Website des Herstellers eintragen oder ändern (leer lassen entfernt sie). */
function WebsiteEditor({ product, onChange }: { product: Product; onChange: (p: Product) => void }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(product.source_url ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  async function save() {
    setError(null)
    setNotice(null)
    const text = value.trim()
    const url = text ? (/^https?:\/\//i.test(text) ? text : `https://${text.replace(/^\/+/, '')}`) : null
    if (url) {
      try {
        if (!new URL(url).hostname.includes('.')) throw new Error()
      } catch {
        setError('Das ist keine gültige Webadresse. Beispiel: www.hersteller.de')
        return
      }
    }
    setBusy(true)
    try {
      const done = await saveProductWebsite(product, url)
      onChange(done.product)
      setNotice(done.notice || null)
      setOpen(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!open)
    return (
      <>
        {notice && <p className="notice-box" role="status">{notice}</p>}
        <button type="button" className="text-button" onClick={() => setOpen(true)}>
          {product.source_url ? 'Website ändern' : 'Website eintragen'}
        </button>
      </>
    )
  return (
    <div className="stack sub">
      <label>
        Website des Herstellers
        <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="url" placeholder="www.hersteller.de" autoComplete="off" autoCapitalize="none" />
      </label>
      <div className="row">
        <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
          {busy ? 'Speichere und prüfe …' : 'Speichern'}
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          Abbrechen
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  )
}

/**
 * Admins: Freigabe für 1c/1d („Sicher glutenfrei“ aus Spurenhinweis ohne Gluten oder Hersteller-Regel).
 * Bis zur Freigabe steht bei dem Produkt „Neues Produkt, Überprüfung ausstehend“.
 */
function ReleaseCard({ product, onChange }: { product: Product; onChange: (p: Product) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!product.pending_release) return null
  return (
    <div className="card stack" aria-label="Freigabe">
      <h3>Freigabe: Sicher glutenfrei?</h3>
      <p>Das Produkt hat keine glutenhaltige Zutat, aber der Hersteller hat nichts bestätigt. Die App schlägt „Sicher glutenfrei“ vor, weil:</p>
      <ul>
        {product.status_reasons
          .filter((r) => /\((1c|1d)\)/.test(r))
          .map((r) => (
            <li key={r}>{r}</li>
          ))}
      </ul>
      <p className="small">Prüfe Zutatenliste und Spurenhinweis auf der Packung. Nach der Freigabe gilt „Sicher glutenfrei“ 6 Monate.</p>
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setError(null)
          try {
            onChange(await repository.releaseProduct(product.id))
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e))
          } finally {
            setBusy(false)
          }
        }}
      >
        Freigeben
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  )
}

/**
 * Admins: Die Website des Herstellers hat „glutenfrei“ gesagt (zählt als Herstellerbestätigung 1a). Hier bewerten Admins die
 * Fundstelle: „Stimmt“ merkt sich die Seite für spätere Suchen, „Stimmt nicht“ nimmt die Bestätigung zurück.
 */
function WebsiteFindingCard({ product, onChange }: { product: Product; onChange: (p: Product) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [finding, setFinding] = useState<{ page_url: string; statement: string } | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let live = true
    void undecidedFinding(product.id).then((f) => live && setFinding(f))
    return () => {
      live = false
    }
  }, [product.id, version])
  if (!finding) return null
  async function act(kind: 'ok' | 'bad') {
    setBusy(true)
    setError(null)
    try {
      if (kind === 'ok') await decideFindings(product.id, 'bestaetigt')
      else {
        const c = product.confirmations.find((x) => x.contact === 'Hersteller-Website')
        if (c) await rejectConfirmation(c.id)
        await decideFindings(product.id, 'abgelehnt')
        const fresh = await repository.getById(product.id)
        if (fresh) onChange(fresh)
      }
      setVersion((v) => v + 1)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card stack" aria-label="Aussage der Hersteller-Website bewerten">
      <h3>Aussage der Hersteller-Website bewerten</h3>
      <p className="notice-box">„{finding.statement}“</p>
      <a href={finding.page_url} target="_blank" rel="noreferrer" className="site-link">
        Fundstelle ansehen: {siteLabel(finding.page_url)} <ExternalLinkIcon />
      </a>
      <p className="small">Die Aussage zählt als Herstellerbestätigung. Steht das wirklich für dieses Produkt dort? Deine Antwort hilft der Suche bei späteren Produkten.</p>
      <div className="row">
        <button type="button" className="primary" disabled={busy} onClick={() => void act('ok')}>
          Stimmt
        </button>
        <button type="button" disabled={busy} onClick={() => void act('bad')}>
          Stimmt nicht
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  )
}

/** Die Mail, aus der die Regeln stammen (nur Admins sehen den Posteingang). */
function ChangeMail({ mailId }: { mailId: string | null }) {
  const [mail, setMail] = useState<{ subject: string | null; received_at: string; body: string } | null>(null)
  useEffect(() => {
    if (!mailId || !supabase) return
    void supabase
      .from('inbound_emails')
      .select('subject, received_at, body')
      .eq('id', mailId)
      .maybeSingle()
      .then(({ data }) => setMail((data as typeof mail) ?? null))
  }, [mailId])
  if (!mail) return null
  return (
    <details className="details-card">
      <summary>Mail ansehen: {mail.subject ?? '(ohne Betreff)'} · {formatDate(mail.received_at.slice(0, 10))}</summary>
      <pre className="mail-text">{mail.body}</pre>
    </details>
  )
}

/** Welche Regeln des Herstellers gelten für dieses Produkt, und warum (nicht)? */
function RuleChecks({ product }: { product: Product }) {
  useRulesVersion()
  const checks = ruleDiagnostics(product)
  if (checks.length === 0) return null
  return (
    <div className="stack">
      <strong>Welche Regel gilt für dieses Produkt?</strong>
      <ul>
        {checks.map((c, i) => (
          <li key={i}>
            <strong>{c.label}</strong> ({c.verdict === 'yes' ? 'glutenfrei' : 'nicht glutenfrei'}): {c.applies ? 'gilt' : 'gilt nicht'} – {c.why}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * „Woher weiß die App das?“: alle Quellen der Einstufung an einem Ort, mit Links zum Nachprüfen: Website des Herstellers,
 * Herstellerbestätigungen (mit Fundstelle oder Mail) und Regeln des Herstellers.
 */
function SourcesCard({ product, isAdmin }: { product: Product; isAdmin: boolean }) {
  useRulesVersion()
  const range = rangeRuleFor(product)
  const spur = ruleFor(product)
  const site = product.source_url ?? (product.contact_domain ? `https://${product.contact_domain}` : null)
  const positives = product.confirmations
  const items: React.ReactNode[] = []
  if (site)
    items.push(
      <li key="site">
        <strong>Website des Herstellers:</strong> <LinkedText text={site} />
      </li>,
    )
  for (const c of positives) {
    const who = [c.contact_name, c.contact_email ?? c.contact_domain].filter(Boolean).join(', ')
    items.push(
      <li key={c.id}>
        <strong>
          {c.contact === 'Admin-Einstufung'
            ? c.confirms_gluten_free
              ? 'Von einem Admin als glutenfrei festgelegt'
              : 'Von einem Admin als NICHT glutenfrei festgelegt'
            : c.contact === 'Hersteller-Website'
              ? c.confirms_gluten_free
                ? 'Aussage der Hersteller-Website: glutenfrei'
                : 'Aussage der Hersteller-Website: Glutenfreiheit nicht garantiert'
              : c.confirms_gluten_free
                ? 'Bestätigung des Herstellers per E-Mail'
                : 'Absage des Herstellers'}
        </strong>{' '}
        vom {germanDates(c.confirmed_at)}
        {who ? ` (${who})` : ''}
        {c.note ? (
          <>
            : <LinkedText text={c.note} />
          </>
        ) : null}
      </li>,
    )
  }
  if (range)
    items.push(
      <li key="range">
        <strong>Regel von {range.manufacturer}</strong>
        {range.scope ? ` („${range.scope}“)` : ''} vom {germanDates(range.confirmed_at ?? '')}
        {range.quote ? <>: „{range.quote}“</> : null}
        {range.source_url ? (
          <>
            {' '}
            · <LinkedText text={range.source_url} />
          </>
        ) : (
          ' · aus einer E-Mail des Herstellers'
        )}
      </li>,
    )
  if (spur)
    items.push(
      <li key="spur">
        <strong>Regel von {spur.manufacturer}:</strong> Spuren werden immer ausgewiesen
        {spur.quote ? <>: „{spur.quote}“</> : null}
        {spur.source_url ? (
          <>
            {' '}
            · <LinkedText text={spur.source_url} />
          </>
        ) : null}
      </li>,
    )
  if (product.certified_label) items.push(<li key="logo"><strong>Glutenfrei-Logo</strong> auf der Packung{product.certification_note ? ` (${product.certification_note})` : ''}</li>)
  return (
    <section className="card stack" aria-label="Quellen">
      <h3>Woher kommt die Einstufung?</h3>
      {items.length > 0 ? (
        <ul>{items}</ul>
      ) : (
        <p className="small">
          Es ist keine Quelle gespeichert. Die Einstufung beruht nur auf der Zutatenliste von der Packung.
          {isAdmin ? ' Tragt unten bei „Hersteller“ die Website ein, dann wird sie untersucht.' : ''}
        </p>
      )}
    </section>
  )
}

/**
 * Admins: ein Produkt nachträglich als glutenfrei oder als NICHT glutenfrei festlegen – immer mit Grund und Quelle.
 * Die Festlegung zählt wie eine Herstellerbestätigung (glutenfrei, 6 Monate) bzw. wie eine Absage (nicht glutenfrei).
 */
function DeclareCard({ product, onChange }: { product: Product; onChange: (p: Product) => void }) {
  const [mode, setMode] = useState<'yes' | 'no' | null>(null)
  const [reason, setReason] = useState('')
  const [source, setSource] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mine = product.confirmations.filter((c) => c.contact === 'Admin-Einstufung')
  async function save() {
    if (!mode) return
    if (reason.trim().length < 3 || source.trim().length < 3) {
      setError('Bitte Grund und Quelle angeben.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const src = source.trim()
      let domain: string | null = null
      try {
        domain = new URL(/^https?:\/\//i.test(src) ? src : `https://${src}`).hostname.replace(/^www\./, '')
        if (!domain.includes('.')) domain = null
      } catch {
        domain = null
      }
      const saved = await repository.addConfirmation(product.id, {
        confirmed_at: new Date().toISOString().slice(0, 10),
        confirms_gluten_free: mode === 'yes',
        contact_name: null,
        contact_email: null,
        contact_domain: domain,
        contact: 'Admin-Einstufung',
        note: `Grund: ${reason.trim()} · Quelle: ${/^[\w-]+\.[\w.-]+/.test(src) && !/\s/.test(src) && !/^https?:/i.test(src) ? `https://${src}` : src}`,
      })
      onChange(saved)
      setMode(null)
      setReason('')
      setSource('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card stack" aria-label="Einstufung festlegen">
      <h3>Einstufung festlegen (Admin)</h3>
      {mine.length > 0 && (
        <ul>
          {mine.map((c) => (
            <li key={c.id}>
              <strong>{c.confirms_gluten_free ? 'Als glutenfrei festgelegt' : 'Als NICHT glutenfrei festgelegt'}</strong> am {germanDates(c.confirmed_at)}
              {c.note ? (
                <>
                  : <LinkedText text={c.note} />
                </>
              ) : null}{' '}
              <button
                type="button"
                className="text-button"
                onClick={async () => {
                  setError(null)
                  try {
                    await rejectConfirmation(c.id)
                    const fresh = await repository.getById(product.id)
                    if (fresh) onChange(fresh)
                  } catch (e) {
                    setError(e instanceof Error ? e.message : String(e))
                  }
                }}
              >
                Entfernen
              </button>
            </li>
          ))}
        </ul>
      )}
      {!mode ? (
        <div className="row">
          <button type="button" onClick={() => setMode('yes')}>
            Als glutenfrei festlegen
          </button>
          <button type="button" onClick={() => setMode('no')}>
            Als NICHT glutenfrei festlegen
          </button>
        </div>
      ) : (
        <>
          <p className="notice-box">
            {mode === 'yes'
              ? 'Das Produkt gilt dann als „Sicher glutenfrei“ (6 Monate), solange keine glutenhaltige Zutat in der Zutatenliste steht.'
              : 'Das Produkt gilt dann als „Gluten“ (nicht glutenfrei), bis die Festlegung entfernt wird.'}
          </p>
          <label>
            Grund
            <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={mode === 'yes' ? 'z. B. Hersteller bestätigt am Telefon, alle Zutaten ohne Gluten' : 'z. B. Hersteller schließt Gluten-Spuren nicht aus'} />
          </label>
          <label>
            Quelle (Link oder Beschreibung)
            <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="z. B. www.hersteller.de/faq oder Mail vom 5.12." autoComplete="off" />
          </label>
          <div className="row">
            <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
              {busy ? 'Speichere …' : mode === 'yes' ? 'Als glutenfrei festlegen' : 'Als NICHT glutenfrei festlegen'}
            </button>
            <button type="button" disabled={busy} onClick={() => setMode(null)}>
              Abbrechen
            </button>
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  )
}
