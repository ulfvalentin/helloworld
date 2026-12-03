import { addRule, deleteRule, ruleFor, useRulesVersion } from '../lib/rules'
import { approveConfirmation } from '../lib/approvals'
import { hostOf } from '../lib/contact'
import { useEffect, useMemo, useState } from 'react'
import { listProductPhotos, type ProductPhoto } from '../lib/photos'
import { completeFromManufacturer } from '../features/email-import/completeProduct'
import { CONFIRMATION_VALID_MONTHS, classify, oatNote } from '../lib/classify'
import { contactDomain } from '../lib/contact'
import { formatDate, infoAge } from '../lib/infoAge'
import { lookupManufacturer } from '../lib/manufacturer'
import { repository } from '../lib/repository'
import type { ManufacturerConfirmation, Product } from '../types'
import { CheckIcon, TriangleAlertIcon, XIcon } from './icons'
import { Verdict } from './Verdict'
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
}) {
  // Begründung mit den gefundenen Wörtern aus den gespeicherten Angaben neu berechnen
  const rulesVersion = useRulesVersion()
  const result = useMemo(
    () =>
      classify({
        manufacturerRule: ruleFor(product),
        ingredientsText: product.ingredients_text,
        labelText: product.label_text,
        certifiedLabel: product.certified_label,
        confirmations: product.confirmations,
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
  return (
    <div className="stack">
      <div className="card result">
        {product.image_url && <img className="product-image" src={product.image_url} alt="" />}
        <h2>{product.name ?? 'Unbenanntes Produkt'}</h2>
        <p className="muted">
          {[product.brand, product.barcode].filter(Boolean).join(' · ')}
        </p>
        <p className="small muted">Angaben eingetragen am {formatDate(age.date)}</p>
        {(reach.domain || reach.email || product.source_url) && (
          <p className="small" data-field="contact">
            Hersteller/Händler:{' '}
            {[
              (product.source_url || reach.domain) && (
                <a key="d" href={product.source_url ?? `https://${reach.domain}`} target="_blank" rel="noreferrer">
                  {product.source_url ? siteLabel(product.source_url) : reach.domain}
                </a>
              ),
              reach.email && (
                <a key="m" href={inquiryLink(reach.email, product)}>
                  {reach.email}
                </a>
              ),
            ]
              .filter(Boolean)
              .map((x, i) => (
                <span key={i}>
                  {i > 0 && ' · '}
                  {x}
                </span>
              ))}
          </p>
        )}
        <button onClick={onEdit}>Angaben bearbeiten</button>
      </div>
      {(searchNotice ?? notice) && (
        <p className="notice-box" role="status">
          {searchNotice ?? notice}
        </p>
      )}
      {missing && (
        <button type="button" onClick={search} disabled={searching}>
          {searching ? 'Suche läuft …' : `${!product.ingredients_text ? 'Zutaten' : 'Foto'}${!product.ingredients_text && !product.image_url ? ' und Foto' : ''} online suchen`}
        </button>
      )}
      {age.stale && (
        <div className="card stack stale" role="alert">
          <h3 className="box-title">
            <TriangleAlertIcon className="icon-orange" /> Angaben aktualisieren
          </h3>
          <p>
            Die Angaben sind älter als {CONFIRMATION_VALID_MONTHS} Monate (eingetragen am {formatDate(age.date)}). Rezepturen ändern sich –
            bitte das Produkt erneut prüfen.
          </p>
          <button type="button" className="primary" onClick={onRescan}>
            Jetzt neu prüfen
          </button>
          {reach.email && (
            <a className="button secondary" href={inquiryLink(reach.email, product)}>
              Beim Hersteller nachfragen ({reach.email})
            </a>
          )}
        </div>
      )}
      <Verdict result={result} onClose={onBack} certified={product.certified_label}>
        {result.status !== 'contains_gluten' && oatNote(product.name, product.ingredients_text) && <p className="notice-box warn">{oatNote(product.name, product.ingredients_text)}</p>}
      </Verdict>

      <div className="card stack">
        <h3>Herstellerbestätigungen</h3>
        <p className="muted small">
          Eine Bestätigung des Herstellers macht ein Produkt für {CONFIRMATION_VALID_MONTHS} Monate zu
          „Sicher glutenfrei lt. Hersteller“.
          {validUntil && ` Letzte positive Bestätigung gilt bis ${validUntil}.`}
        </p>
        {product.confirmations.length === 0 ? (
          <p className="muted">Noch keine Anfrage dokumentiert.</p>
        ) : (
          <ul className="confirmations">
            {product.confirmations.map((c) => (
              <li key={c.id}>
                <strong>{c.confirmed_at}</strong> – {c.confirms_gluten_free ? (
                  <span className="inline-status ok">
                    <CheckIcon /> glutenfrei bestätigt
                  </span>
                ) : (
                  <span className="inline-status bad">
                    <XIcon /> nicht bestätigt
                  </span>
                )}
                <ContactLine c={c} />
                {c.confirms_gluten_free && c.approved_at === null && (
                  <div className="pending-line">
                    <span className="chip-status tone-warn">wartet auf Freigabe</span>
                    {isAdmin && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={async () => {
                          await approveConfirmation(c.id).catch((e) => alert(e instanceof Error ? e.message : String(e)))
                          const fresh = await repository.getById(product.id)
                          if (fresh) onChange(fresh)
                        }}
                      >
                        Freigeben
                      </button>
                    )}
                  </div>
                )}
                {c.note && <div className="small">{c.note}</div>}
              </li>
            ))}
          </ul>
        )}
        <ConfirmationForm productId={product.id} onSaved={onChange} />
      </div>

      <ScanPhotos productId={product.id} />
      <RuleCard product={product} isAdmin={isAdmin} />

      <DeleteProduct product={product} onDeleted={onDeleted} />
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
  const [open, setOpen] = useState(false)
  const [manufacturer, setManufacturer] = useState(product.brand ?? '')
  const [domain, setDomain] = useState(product.contact_domain ?? (product.source_url ? (hostOf(product.source_url) ?? '') : ''))
  const [quote, setQuote] = useState('')
  const [source, setSource] = useState('')
  const [error, setError] = useState<string | null>(null)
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
          <button type="button" className="text-button" onClick={() => void deleteRule(rule.id).catch((e) => setError(String(e)))}>
            Regel entfernen
          </button>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    )
  if (!isAdmin) return null
  return (
    <div className="card stack" aria-label="Hersteller-Regel anlegen">
      <h3>Hersteller-Regel (nur Admins)</h3>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)}>
          Hersteller weist Spuren immer aus …
        </button>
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
              void addRule({
                manufacturer: manufacturer.trim(),
                domain: domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '') || null,
                quote: quote.trim(),
                source_url: source.trim() || null,
              })
                .then(() => setOpen(false))
                .catch((e) => setError(e instanceof Error ? e.message : String(e)))
            }
          >
            Regel speichern
          </button>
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
      <button type="button" className="delete-button" onClick={() => setAsking(true)}>
        Datenbankeintrag löschen
      </button>
    )
  return (
    <div className="card stack" role="alertdialog" aria-label="Eintrag löschen">
      <p>
        „{product.name ?? 'Unbenanntes Produkt'}“ mit allen Herstellerbestätigungen löschen? Das kann nicht rückgängig gemacht werden.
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
