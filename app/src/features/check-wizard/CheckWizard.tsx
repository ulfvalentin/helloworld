import { useEffect, useMemo, useRef, useState } from 'react'
import { CameraIcon, CheckIcon, LoaderIcon, MinusIcon, SearchIcon } from '../../components/icons'
import { Verdict } from '../../components/Verdict'
import { Viewfinder } from '../../components/Viewfinder'
import { STATUS_META, classify, oatNote } from '../../lib/classify'
import { repository } from '../../lib/repository'
import type { ProgressStep, StepId } from '../../lib/runCheck'
import type { ScanFlow } from '../../lib/useScanFlow'
import type { Product } from '../../types'

/**
 * „Lebensmittel prüfen“ in drei Schritten, damit niemand überlegen muss, was als Nächstes kommt:
 * 1. Barcode scannen (oder „Kein Barcode auf der Packung“) – gleicht mit der Datenbank ab
 * 2. Foto der Zutatenliste und Foto der Hersteller-Adresse (je ein eigener Knopf)
 * 3. Internet-Suche läuft (Rad), danach die Ergebnisseite
 */
export function CheckWizard({
  scan,
  onOpenProduct,
  saved = null,
  onDismissSaved,
}: {
  scan: ScanFlow
  onOpenProduct: (p: Product) => void
  /** gerade gespeichertes Produkt – wird oben bestätigt, bis das nächste beginnt */
  saved?: Product | null
  onDismissSaved?: () => void
}) {
  const { files, setFiles, barcode, setBarcode, busy, steps, error } = scan
  // Wer zurückkommt (z. B. nach einem Fehler), landet wieder bei den Fotos
  const [step, setStep] = useState<1 | 2>(files.length || barcode ? 2 : 1)
  const [looking, setLooking] = useState(false)
  const [found, setFound] = useState<Product | null>(null)
  const [typed, setTyped] = useState('')
  const [typing, setTyping] = useState(false)

  // Texterkennung schon laden, während der Nutzer scannt und fotografiert
  useEffect(() => {
    void import('../../lib/ocr').then((m) => m.warmUp())
  }, [])

  /** Barcode erkannt oder eingetippt: in der Datenbank nachsehen, sonst weiter zu den Fotos. */
  async function takeBarcode(code: string) {
    if (looking) return
    onDismissSaved?.()
    setBarcode(code)
    setLooking(true)
    const hit = await repository.getByBarcode(code).catch(() => null)
    setLooking(false)
    if (hit) setFound(hit)
    else setStep(2)
  }

  function nextProduct() {
    scan.reset()
    setFound(null)
    setTyped('')
    setStep(1)
  }

  // Schritt 3: Suche läuft
  if (busy) return <Research steps={steps} onCancel={scan.cancel} withPhotos={files.length > 0} />

  if (step === 1)
    return (
      <div className="page stack" data-page="check" data-step="1">
        <StepHead n={1} title="Barcode scannen" />
        {saved && !found && !barcode && (
          <div className="card saved-card" role="status">
            <CheckIcon className="icon-green" />
            <span>
              <strong>Gespeichert:</strong> {saved.name ?? 'Produkt'} – {STATUS_META[saved.status].label}
            </span>
            <button type="button" className="text-button" onClick={() => onOpenProduct(saved)}>
              Ansehen
            </button>
          </div>
        )}
        {found ? (
          <FoundProduct
            product={found}
            onNext={nextProduct}
            onOpen={() => {
              scan.reset()
              onOpenProduct(found)
            }}
            onRecheck={() => {
              setFound(null)
              setStep(2)
            }}
          />
        ) : barcode ? (
          <div className="card stack">
            <p>
              Barcode <strong>{barcode}</strong> – noch nicht in der Datenbank.
            </p>
            {files.length > 0 && <p className="muted">{files.length === 1 ? '1 Foto' : `${files.length} Fotos`} gemerkt.</p>}
            <button type="button" className="primary" onClick={() => setStep(2)}>
              Weiter zu den Fotos
            </button>
            <button type="button" onClick={() => setBarcode('')}>
              Anderen Barcode scannen
            </button>
          </div>
        ) : (
          <>
            <p className="lead">Wir schauen nach, ob das Produkt schon geprüft wurde.</p>
            <Viewfinder onCode={(code) => void takeBarcode(code)} paused={looking} onUnavailable={() => setTyping(true)} />
            {looking && (
              <p role="status">
                <LoaderIcon className="spin" /> Suche in der Datenbank …
              </p>
            )}
            <button
              type="button"
              className="big-secondary"
              onClick={() => {
                onDismissSaved?.()
                setBarcode('')
                setStep(2)
              }}
              disabled={looking}
            >
              Kein Barcode auf der Packung
            </button>
            {typing ? (
              <div className="stack">
                <label>
                  Zahlen unter dem Barcode eintippen
                  <input inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))} placeholder="z. B. 4008400402222" />
                </label>
                <button type="button" onClick={() => void takeBarcode(typed)} disabled={typed.length < 8 || looking}>
                  <SearchIcon /> Barcode suchen
                </button>
              </div>
            ) : (
              <button type="button" className="text-button" onClick={() => setTyping(true)}>
                Barcode lieber eintippen
              </button>
            )}
          </>
        )}
      </div>
    )

  return (
    <Photos
      barcode={barcode}
      files={files}
      setFiles={setFiles}
      error={error}
      canStart={scan.canStart}
      onStart={() => void scan.start()}
      onBack={() => {
        setFound(null)
        setStep(1)
      }}
    />
  )
}

/** Barcode ist schon in der Datenbank: Urteil groß zeigen, nächste Aktion eindeutig. */
function FoundProduct({ product, onNext, onOpen, onRecheck }: { product: Product; onNext: () => void; onOpen: () => void; onRecheck: () => void }) {
  const result = useMemo(
    () =>
      classify({
        ingredientsText: product.ingredients_text,
        labelText: product.label_text,
        certifiedLabel: product.certified_label,
        confirmations: product.confirmations,
      }),
    [product],
  )
  return (
    <div className="stack" role="status">
      <p className="lead">
        Schon geprüft: <strong>{product.name ?? 'Unbenanntes Produkt'}</strong>
        {product.brand ? ` (${product.brand})` : ''}
      </p>
      <Verdict result={result}>{result.status !== 'contains_gluten' && oatNote(product.name, product.ingredients_text) && <p className="notice-box warn">{oatNote(product.name, product.ingredients_text)}</p>}</Verdict>
      <button type="button" className="primary" onClick={onNext}>
        Nächstes Produkt prüfen
      </button>
      <button type="button" onClick={onOpen}>
        Eintrag ansehen
      </button>
      <button type="button" className="text-button" onClick={onRecheck}>
        Trotzdem neu prüfen
      </button>
    </div>
  )
}

/** Schritt 2: je ein Foto für Zutatenliste und Hersteller-Adresse, Logo optional. */
function Photos({
  barcode,
  files,
  setFiles,
  error,
  canStart,
  onStart,
  onBack,
}: {
  barcode: string
  files: File[]
  setFiles: (f: File[]) => void
  error: string | null
  canStart: boolean
  onStart: () => void
  onBack: () => void
}) {
  // Reihenfolge in `files`: [Zutatenliste, Hersteller-Adresse, weitere …]; leere Plätze werden ausgelassen
  const [slots, setSlots] = useState<{ zutaten: File | null; kontakt: File | null; weitere: File[] }>(() => ({
    zutaten: files[0] ?? null,
    kontakt: files[1] ?? null,
    weitere: files.slice(2),
  }))
  const [noContact, setNoContact] = useState(false)
  const update = (next: typeof slots) => {
    setSlots(next)
    setFiles([next.zutaten, next.kontakt, ...next.weitere].filter((f): f is File => f !== null))
  }
  const secondSlot = useRef<HTMLDivElement>(null)
  const hasPhoto = files.length > 0
  const ready = hasPhoto && (Boolean(slots.kontakt) || noContact)

  return (
    <div className="page stack" data-page="check" data-step="2">
      <button type="button" className="text-button back-link" onClick={onBack}>
        ‹ Zurück
      </button>
      <StepHead n={2} title="Fotos aufnehmen" />
      <p className="lead">{barcode ? `Barcode ${barcode} ist neu. Mach bitte zwei Fotos von der Packung.` : 'Ohne Barcode sind die Fotos besonders wichtig.'}</p>

      <PhotoSlot
        n={1}
        title="Zutatenliste"
        hint="Nur die Zutatenliste ins Bild. Nah ran, gerade halten, auf gutes Licht achten."
        question="Kannst du die Zutaten auf dem Foto gut lesen?"
        file={slots.zutaten}
        primary={!slots.zutaten}
        onPick={(f) => update({ ...slots, zutaten: f })}
        onConfirmed={() => !slots.kontakt && secondSlot.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })}
      />
      <div ref={secondSlot}>
        <PhotoSlot
          n={2}
          title="Hersteller-Adresse"
          hint="Steht meist klein auf der Rückseite: Firmenname, Anschrift oder Internetadresse (z. B. www.hersteller.de)."
          question="Kannst du Firmenname oder Internetadresse gut lesen?"
          file={slots.kontakt}
          primary={Boolean(slots.zutaten) && !slots.kontakt && !noContact}
          onPick={(f) => {
            setNoContact(false)
            update({ ...slots, kontakt: f })
          }}
          skip={
            !slots.kontakt &&
            (noContact ? (
              <p className="small">Ohne Hersteller-Adresse – in Ordnung.</p>
            ) : (
              <button type="button" className="text-button" onClick={() => setNoContact(true)}>
                Keine Hersteller-Adresse auf der Packung
              </button>
            ))
          }
        />
      </div>
      <label className="text-button add-photo">
        + Glutenfrei-Logo oder weiteres Foto aufnehmen{slots.weitere.length ? ` (${slots.weitere.length} gemerkt)` : ''}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) update({ ...slots, weitere: [...slots.weitere, f] })
          }}
        />
      </label>

      {error && (
        <div className="card stack" role="alert">
          <p>
            <strong>Die Suche hat nicht geklappt.</strong> Bitte noch einmal versuchen.
          </p>
          <details className="small">
            <summary>Technische Meldung</summary>
            {error}
          </details>
        </div>
      )}
      {ready ? (
        <button type="button" className="primary" onClick={onStart} disabled={!canStart}>
          {error ? 'Noch einmal versuchen' : 'Weiter: Produkt im Internet suchen'}
        </button>
      ) : hasPhoto ? null : (
        barcode && (
          <button type="button" className="text-button" onClick={onStart} disabled={!canStart}>
            Ohne Fotos weiter (nur mit dem Barcode suchen)
          </button>
        )
      )}
    </div>
  )
}

/**
 * Ein Foto-Platz. Nach der Aufnahme wird das Foto groß gezeigt mit der Frage, ob man es lesen kann –
 * so fallen unscharfe Fotos sofort auf und nicht erst beim Ergebnis.
 */
function PhotoSlot({
  n,
  title,
  hint,
  question,
  file,
  primary,
  onPick,
  onConfirmed,
  skip,
}: {
  n: number
  title: string
  hint: string
  question: string
  file: File | null
  primary: boolean
  onPick: (f: File) => void
  onConfirmed?: () => void
  skip?: React.ReactNode
}) {
  const [preview, setPreview] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState(Boolean(file))
  const card = useRef<HTMLDivElement>(null)
  // Nach der Aufnahme Frage und beide Knöpfe ganz ins Bild holen
  useEffect(() => {
    if (preview && !confirmed) card.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' })
  }, [preview, confirmed])
  useEffect(() => {
    if (!file) return setPreview(null)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setConfirmed(false)
    onPick(f)
  }
  const camera = (label: string, cls: string) => (
    <label className={cls}>
      <CameraIcon /> {label}
      <input type="file" accept="image/*" capture="environment" onChange={pick} hidden />
    </label>
  )
  return (
    <div ref={card} className={`card stack photo-slot${file && confirmed ? ' done' : ''}`} data-slot={n}>
      <h3 className="box-title">
        {file && confirmed ? <CheckIcon className="icon-green" /> : <span className="slot-number">{n}</span>} Foto {n}: {title}
      </h3>
      {file && preview && !confirmed ? (
        <>
          <img className="slot-check" src={preview} alt={`Foto ${n}: ${title}`} />
          <p className="lead">{question}</p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              setConfirmed(true)
              onConfirmed?.()
            }}
          >
            Ja, passt
          </button>
          {camera('Nein, neu aufnehmen', 'photo-button secondary')}
        </>
      ) : file && preview ? (
        <div className="slot-done">
          <img src={preview} alt={`Foto ${n}: ${title}`} />
          {camera('Neu aufnehmen', 'photo-button secondary')}
        </div>
      ) : (
        <>
          <p>{hint}</p>
          {camera('Foto aufnehmen', `photo-button${primary ? '' : ' secondary'}`)}
          <label className="text-button">
            Foto aus der Galerie wählen
            <input type="file" accept="image/*" onChange={pick} hidden />
          </label>
          {skip}
        </>
      )}
    </div>
  )
}

/** Schritt 3: großes Rad und drei verständliche Zeilen statt der technischen Prüfschritte. */
const RESEARCH: { label: string; ids: StepId[] }[] = [
  { label: 'Zutaten vom Foto lesen', ids: ['foto'] },
  { label: 'Hersteller-Seite durchsuchen', ids: ['hersteller', 'openfoodfacts'] },
  { label: 'Ergebnis zusammenstellen', ids: ['abgleich'] },
]

function Research({ steps, onCancel, withPhotos }: { steps: ProgressStep[] | null; onCancel: () => void; withPhotos: boolean }) {
  const state = (ids: StepId[]) => {
    const mine = (steps ?? []).filter((s) => ids.includes(s.id))
    if (mine.length && mine.every((s) => s.state === 'fertig')) return 'fertig'
    return mine.some((s) => s.state === 'läuft') ? 'läuft' : 'wartet'
  }
  return (
    <div className="page stack" data-page="check" data-step="3">
      <StepHead n={3} title="Produkt im Internet suchen" />
      <div className="research" role="status" aria-live="polite">
        <LoaderIcon size={64} className="spin" />
        <p className="lead">Wir suchen im Internet nach Angaben zu diesem Produkt. Das dauert bis zu einer Minute.</p>
      </div>
      <ul className="research-steps">
        {RESEARCH.map((r, i) => {
          const s = state(i === 0 ? [...r.ids, 'datenbank'] : r.ids)
          return (
            <li key={r.label} className={`step-${s}`}>
              {s === 'fertig' ? <CheckIcon /> : s === 'läuft' ? <LoaderIcon className="spin" /> : <MinusIcon />}
              {i === 0 && !withPhotos ? 'Produkt anhand des Barcodes suchen' : r.label}
            </li>
          )
        })}
      </ul>
      <button type="button" onClick={onCancel}>
        Abbrechen
      </button>
    </div>
  )
}

function StepHead({ n, title }: { n: 1 | 2 | 3; title: string }) {
  return (
    <div className="step-head">
      <p className="step-count">Schritt {n} von 3</p>
      <div className="segments" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <span key={i} className={i <= n ? 'on' : ''} />
        ))}
      </div>
      <h1>{title}</h1>
    </div>
  )
}
