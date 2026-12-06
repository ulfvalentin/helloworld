import { track } from '../../lib/track'
import { rulesFor, useRulesVersion } from '../../lib/rules'
import { useMemo, useState } from 'react'
import { PencilIcon, SearchIcon } from '../../components/icons'
import { CheckProgress } from '../../components/CheckProgress'
import { PhotoButtons } from '../../components/PhotoButtons'
import { Verdict } from '../../components/Verdict'
import { classify, oatNote } from '../../lib/classify'
import { lookupManufacturer } from '../../lib/manufacturer'
import { repository } from '../../lib/repository'
import { uploadProductPhotos } from '../../lib/photos'
import { COIN_RULES, demoAward } from '../../lib/coins'
import { recordFinding } from '../../lib/findings'
import { checkProductSite } from '../../lib/siteCheck'
import { assembleDraft, sourceFields } from '../../lib/runCheck'
import type { ProgressStep } from '../../lib/runCheck'
import type { CheckReport, Draft, IngredientInfo, Product, ProductInput } from '../../types'
import { CheckSteps } from './CheckSteps'
import { IngredientsSection } from './IngredientsSection'
import { Notes } from './Notes'
import { ProductSummary } from './ProductSummary'

/**
 * Scan-Seite: das Ergebnis nach dem Scan. Einstufung mit Begründung, Zutaten, Produktangaben und Speichern.
 * Beschreibung und Regeln: FEATURE.md in diesem Ordner.
 */
export function ScanPage({
  draft,
  onSaved,
  onSavedNext,
  onCancel,
  photos = [],
  onAddPhotos,
  steps = null,
  checkError = null,
  isAdmin = false,
}: {
  draft: Draft
  onSaved: (p: Product, earnedCoins?: number) => void
  /** Nach dem Speichern direkt das nächste Produkt prüfen (ohne Angabe: Knopf fehlt) */
  onSavedNext?: (p: Product, earnedCoins?: number) => void
  onCancel: () => void
  /** Prüft erneut mit den bisherigen plus diesen Fotos; `carry` übernimmt die bisherigen Angaben */
  /** Fotos dieser Prüfung – werden beim Speichern am Produkt abgelegt */
  photos?: File[]
  onAddPhotos?: (files: File[], carry: { barcode: string | null; name: string | null; brand: string | null; website?: string | null }) => void
  /** Fortschritt der erneuten Prüfung (`null`: keine läuft) */
  steps?: ProgressStep[] | null
  checkError?: string | null
  /** Nur Admins korrigieren Angaben und überschreiben vorhandene Produkte */
  isAdmin?: boolean
}) {
  const [input, setInput] = useState<ProductInput>(draft.input)
  const [ingredients, setIngredients] = useState<IngredientInfo>(draft.ingredients)
  const [check, setCheck] = useState<CheckReport>(draft.check)
  const [context, setContext] = useState(draft.context)
  /** Hersteller-Seite sagt eindeutig „glutenfrei“: zählt wie eine Herstellerbestätigung (1a) */
  const [claim, setClaim] = useState(draft.websiteClaim ?? null)
  const today = new Date().toISOString().slice(0, 10)
  const recentSame = (draft.existing?.confirmations ?? []).some(
    (c) => c.confirms_gluten_free === !claim?.denied && Date.parse(today) - Date.parse(c.confirmed_at) < 30 * 864e5,
  )
  const recentPositive = recentSame
  const claimConfirmation =
    claim && !recentPositive
      ? [{ confirmed_at: today, confirms_gluten_free: !claim.denied }]
      : []
  const [editing, setEditing] = useState(false)
  // Hat der Nutzer die Zutaten selbst eingegeben/korrigiert, gelten sie als geprüft
  const [edited, setEdited] = useState(false)
  const [looking, setLooking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const reliable = ingredients.trusted || edited
  const rulesVersion = useRulesVersion()
  const result = useMemo(
    () =>
      classify({
        ...rulesFor(input),
        ingredientsText: input.ingredients_text,
        labelText: input.label_text,
        certifiedLabel: input.certified_label,
        confirmations: [...(draft.existing?.confirmations ?? []), ...claimConfirmation],
        // Freigabe (1c/1d): ein Admin gibt sofort frei, bei Nutzern prüft später ein Admin; vorhandene Produkte behalten ihre Freigabe
        releasedAt: draft.existing ? draft.existing.released_at : isAdmin ? new Date().toISOString() : null,
        checkedAt: context.edit ? (draft.existing?.info_updated_at ?? draft.existing?.updated_at)?.slice(0, 10) : null,
        ingredientsReliable: reliable,
      }),
    [input, draft.existing, reliable, rulesVersion, claim, isAdmin],
  )
  // Wurden weder Zutaten noch ein verlässlicher Text erkannt, lassen sich weitere Fotos nachreichen
  const needsMorePhotos = Boolean(onAddPhotos) && !context.edit && !(!isAdmin && Boolean(draft.existing)) && (!input.ingredients_text || !reliable)
  // Fotos lassen sich immer nachreichen (z. B. nach einem reinen Barcode-Scan); fehlt die Zutatenliste, steht der Kasten oben
  const canAddPhotos = Boolean(onAddPhotos) && !context.edit
  const photoCard = canAddPhotos && (
    <div className="card stack" aria-label="Fotos hinzufügen">
      <h3>{needsMorePhotos ? 'Weitere Fotos hinzufügen' : 'Fotos hinzufügen'}</h3>
      {needsMorePhotos ? (
        <ul>
          <li>{input.ingredients_text ? 'Die Zutatenliste war schwer lesbar.' : 'Es wurde keine Zutatenliste erkannt.'}</li>
          <li>Zutatenliste einzeln, aus der Nähe, gerade und scharf fotografieren.</li>
          <li>Die bisherigen Fotos bleiben erhalten.</li>
        </ul>
      ) : (
        <p className="muted small">
          Fotografiere zum Beispiel die Zutatenliste oder das Glutenfrei-Logo – die Prüfung läuft dann mit allen Fotos neu.
        </p>
      )}
      <PhotoButtons
        disabled={Boolean(steps)}
        onPick={(files) => onAddPhotos!(files, { barcode: input.barcode, name: input.name, brand: input.brand, website: input.source_url })}
      />
      {steps && <CheckProgress steps={steps} />}
      {checkError && <p className="error">{checkError}</p>}
    </div>
  )
  const set = <K extends keyof ProductInput>(key: K, value: ProductInput[K]) =>
    setInput((prev) => ({ ...prev, [key]: value }))

  const canSearch = Boolean(input.name || input.barcode || draft.hints.length >= 3)

  /** „Hersteller-Website prüfen“: sucht erneut mit den (ggf. korrigierten) Angaben und berechnet den Abgleich neu. */
  async function checkManufacturer() {
    setLooking(true)
    const found = await lookupManufacturer({
      name: input.name,
      brand: input.brand,
      barcode: input.barcode,
      urls: [...new Set([...(input.source_url ? [input.source_url] : []), ...draft.websites])],
      hints: draft.hints,
    })
    // Angaben, die der Nutzer geändert hat, haben Vorrang
    const next = assembleDraft(
      {
        ...context,
        code: input.barcode ?? context.code,
        searched: true,
        manufacturer: found,
        websites: [...new Set([...(input.source_url ? [input.source_url] : []), ...context.websites])],
      },
      {
        name: input.name !== check.identity.name ? input.name : null,
        brand: input.brand !== (check.identity.brand ?? check.identity.company) ? input.brand : null,
      },
    )
    setContext(next.context)
    setClaim(next.websiteClaim ?? null)
    setCheck(next.check)
    setIngredients(next.ingredients)
    setEdited(false)
    setInput((prev) => ({
      ...prev,
      name: prev.name ?? next.input.name,
      brand: prev.brand ?? next.input.brand,
      ingredients_text: next.input.ingredients_text,
      label_text: next.input.label_text,
      source_url: next.input.source_url ?? prev.source_url,
      contact_domain: next.input.contact_domain ?? prev.contact_domain,
    }))
    setLooking(false)
  }

  async function save(next = false) {
    setSaving(true)
    setError(null)
    try {
      // Eine unsicher gelesene, nicht korrigierte Liste nicht speichern: Sie würde später ohne den Warnhinweis
      // als „Keine glutenhaltigen Zutaten“ erscheinen. Der Rohtext (label_text) bleibt und wird auf Gluten durchsucht.
      const toSave = reliable ? input : { ...input, ingredients_text: null }
      let product = await repository.saveProduct(toSave, draft.existing?.id)
      if (isAdmin && toSave.source_url && (product.source_url ?? null) !== toSave.source_url)
        throw new Error('Die Website wurde von der Datenbank nicht gespeichert. Vermutlich fehlt die Migration 20261203000000_product_source_url.sql in Supabase.')
      // Aussage der Hersteller-Seite als Bestätigung ablegen (Admins sofort gültig, bei Nutzern nach Freigabe)
      if (claim && !recentPositive) {
        let domain: string | null = null
        try {
          domain = new URL(claim.url).hostname.replace(/^www\./, '')
        } catch {
          // ohne Domain speichern
        }
        await repository
          .addConfirmation(product.id, {
            confirmed_at: today,
            confirms_gluten_free: !claim.denied,
            contact_name: null,
            contact_email: null,
            contact_domain: domain,
            contact: 'Hersteller-Website',
            note: `Hersteller-Website ${claim.url}: „${claim.statement}“`,
          })
          .catch(() => null)
        // Fundstelle merken: Ein Admin vergleicht sie bei der Freigabe, und die Suche lernt daraus
        await recordFinding({ product_id: product.id, page_url: claim.url, statement: claim.statement }).catch(() => null)
      }
      await repository.recordScan(product.id, draft.ocrText)
      // Neue oder geänderte Website: sofort untersuchen (Zutaten, Foto, Aussage „glutenfrei“); die neue Bewertung folgt direkt
      if (isAdmin && product.source_url && product.source_url !== (draft.existing?.source_url ?? null)) {
        const checked = await checkProductSite(product).catch(() => null)
        if (checked) product = checked.product
      }
      // Alle Fotos des Scans in der Datenbank aufbewahren (Fehler dabei stoppen das Speichern nicht)
      await uploadProductPhotos(product.id, photos).catch(() => null)
      track('check_saved', { status: result.status, new: !draft.existing, photos: photos.length, source: ingredients.source ?? 'keine' })
      // Neues Produkt = +1 Coin (mit Datenbank vergibt ein Trigger; ohne Datenbank, im Demo, hier)
      const created = !draft.existing && Date.now() - Date.parse(product.created_at) < 60000
      if (created) demoAward('scan', product.id)
      const earned = created ? COIN_RULES.scan : 0
      if (next && onSavedNext) onSavedNext(product, earned)
      else onSaved(product, earned)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const discard = () => (context.edit ? onCancel() : setConfirmDiscard(true))
  // Hafer-Hinweis nur, wenn das Urteil nicht ohnehin „Enthält Gluten“ lautet
  const oat = result.status === 'contains_gluten' ? null : oatNote(input.name, input.ingredients_text)
  const nextFlow = !context.edit && Boolean(onSavedNext)
  // Standardnutzer legen neue Produkte an, ändern aber keine vorhandenen
  const locked = !isAdmin && Boolean(draft.existing)
  // Ohne Namen findet man den Eintrag in der Datenbank nicht wieder
  const needsName = !context.edit && !input.name?.trim()
  const nameHint = needsName && <p className="lead">Bitte zuerst den Produktnamen eintragen.</p>
  const saveError = error && <p className="error" role="alert">Speichern hat nicht geklappt. Bitte noch einmal tippen. ({error})</p>
  return (
    <div className="stack scan-page" aria-label="Scan-Seite" data-page="scan-page">
      <Verdict result={result} certified={input.certified_label}>
        <ProductSummary input={input} identity={check.identity} />
        {needsName && (
          <label className="required-name">
            Wie heißt das Produkt? (steht vorne auf der Packung)
            <input value={input.name ?? ''} onChange={(e) => set('name', e.target.value || null)} autoComplete="off" />
          </label>
        )}
        {oat && <p className="notice-box warn">{oat}</p>}
      </Verdict>

      {needsMorePhotos && photoCard}

      {locked ? (
        <div className="card stack">
          <p className="lead">
            <strong>Dieses Produkt gibt es schon.</strong>
          </p>
          <p>Vorhandene Einträge ändern nur Admins. Stimmt etwas nicht, schreibe im Eintrag eine Anmerkung – ein Admin liest sie.</p>
          <button type="button" className="primary" onClick={() => onSaved(draft.existing!)}>
            Zum Eintrag und Anmerkung schreiben
          </button>
          {onSavedNext && (
            <button type="button" onClick={() => onSavedNext(draft.existing!)}>
              Nächstes Produkt prüfen
            </button>
          )}
        </div>
      ) : nextFlow ? (
        <>
          <button type="button" onClick={() => save()} disabled={saving || needsName}>
            Speichern und Eintrag ansehen
          </button>
          <button type="button" className="text-button" onClick={discard}>
            Nicht speichern
          </button>
          <div className="action-bar stack">
            {nameHint}
            {saveError}
            <button className="primary" onClick={() => save(true)} disabled={saving || needsName}>
              {saving ? 'Speichere …' : 'Speichern – nächstes Produkt'}
            </button>
          </div>
        </>
      ) : (
        <>
          {nameHint}
          {saveError}
          <button className="primary" onClick={() => save()} disabled={saving || needsName}>
            {saving ? 'Speichere …' : draft.existing ? 'Änderungen speichern' : 'In Datenbank speichern'}
          </button>
          <button type="button" className="text-button" onClick={discard}>
            {context.edit ? 'Abbrechen' : 'Nicht speichern'}
          </button>
        </>
      )}

      {/* Hinweise (Allergene, Spuren, Unterschiede zur Hersteller-Seite) sind wichtig – nicht eingeklappt */}
      {check.notes.length > 0 && <Notes notes={check.notes} />}

      {confirmDiscard && (
        <div className="dialog-backdrop" onClick={() => setConfirmDiscard(false)}>
          <div className="card stack dialog" role="alertdialog" aria-modal="true" aria-label="Prüfung verwerfen" onClick={(e) => e.stopPropagation()}>
            <p className="lead">
              <strong>Prüfung wirklich verwerfen?</strong>
            </p>
            <p>Das Ergebnis wird nicht gespeichert.</p>
            <button type="button" className="primary" onClick={() => setConfirmDiscard(false)} autoFocus>
              Zurück zum Ergebnis
            </button>
            <button
              type="button"
              onClick={() => {
                track('check_discarded', { status: result.status })
                onCancel()
              }}
            >
              Ja, verwerfen
            </button>
          </div>
        </div>
      )}

      <details className="card details-card" open={context.edit ? true : undefined}>
        <summary>{isAdmin ? 'Details und Korrekturen' : 'Details'}</summary>
        <div className="stack" style={{ marginTop: 12 }}>
          <h3>Zutaten</h3>
          {editing ? (
            <textarea
              rows={6}
              value={input.ingredients_text ?? ''}
              onChange={(e) => {
                set('ingredients_text', e.target.value || null)
                setEdited(true)
              }}
              aria-label="Zutaten"
            />
          ) : (
            <IngredientsSection text={input.ingredients_text} info={ingredients} edited={edited} reconciliation={check.reconciliation} />
          )}
          {isAdmin && (
          <div className="row">
            <button type="button" onClick={() => setEditing(!editing)}>
              {editing ? (
                'Fertig'
              ) : (
                <>
                  <PencilIcon /> Zutaten korrigieren
                </>
              )}
            </button>
            {ingredients.source !== 'hersteller' && (
              <button type="button" onClick={checkManufacturer} disabled={looking || !canSearch}>
                {looking ? (
                  'Suche läuft …'
                ) : (
                  <>
                    <SearchIcon /> Hersteller-Website prüfen
                  </>
                )}
              </button>
            )}
          </div>
          )}
          {isAdmin && !canSearch && ingredients.source !== 'hersteller' && <p className="muted small">Für die Suche zuerst unten den Produktnamen eintragen.</p>}
          {ingredients.message && ingredients.lookup !== 'found' && <p className="muted small">{ingredients.message}</p>}
          {isAdmin && (
          <label className="checkbox">
            <input type="checkbox" checked={input.certified_label} onChange={(e) => set('certified_label', e.target.checked)} />
            <span>
              <strong>Zertifizierungslogo auf der Packung</strong> (durchgestrichene Ähre mit Lizenznummer, z. B. „DE-020-012“)
            </span>
          </label>
          )}
          {isAdmin && input.certified_label && (
            <label>
              Lizenznummer / Notiz zum Logo
              <input value={input.certification_note ?? ''} onChange={(e) => set('certification_note', e.target.value || null)} />
            </label>
          )}

          {isAdmin && !needsMorePhotos && photoCard}
          {!context.edit && <CheckSteps check={check} />}

          {isAdmin && (<>
          <h3>Produkt bearbeiten</h3>
          <div className="row">
            <label>
              Produkt
              <input value={input.name ?? ''} onChange={(e) => set('name', e.target.value || null)} />
            </label>
            <label>
              Hersteller / Marke
              <input value={input.brand ?? ''} onChange={(e) => set('brand', e.target.value || null)} />
            </label>
          </div>
          <label>
            Barcode
            <input inputMode="numeric" value={input.barcode ?? ''} onChange={(e) => set('barcode', e.target.value.replace(/\D/g, '') || null)} />
          </label>
          <label>
            Website des Herstellers
            <input
              inputMode="url"
              autoCapitalize="none"
              autoComplete="off"
              placeholder="www.hersteller.de"
              value={input.source_url ?? ''}
              onChange={(e) => set('source_url', e.target.value || null)}
              onBlur={(e) => {
                const text = e.target.value.trim()
                if (!text) return set('source_url', null)
                const url = /^https?:\/\//i.test(text) ? text : `https://${text.replace(/^\/+/, '')}`
                try {
                  const f = sourceFields(url, null, { source_url: draft.existing?.source_url, contact_domain: input.contact_domain })
                  set('source_url', url)
                  if (f.contact_domain) set('contact_domain', f.contact_domain)
                } catch {
                  set('source_url', url)
                }
              }}
            />
          </label>
          <details>
            <summary>Erkannten Text vom Foto anzeigen</summary>
            <textarea rows={6} value={input.label_text ?? ''} onChange={(e) => set('label_text', e.target.value || null)} aria-label="Erkannter Text" />
            <p className="muted small">Wird zusätzlich auf Gluten durchsucht, auch wenn er in der Zutatenliste oben nicht auftaucht.</p>
          </details>
          </>)}
        </div>
      </details>
    </div>
  )
}
