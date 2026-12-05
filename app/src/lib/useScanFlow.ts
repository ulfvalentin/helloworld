import { track } from './track'
import { useRef, useState } from 'react'
import { readLabel } from './labelReader'
import { lookupManufacturer } from './manufacturer'
import { lookupOpenFoodFacts } from './openFoodFacts'
import { repository } from './repository'
import { type ProgressStep, STEP_LABELS, runCheck } from './runCheck'
import type { Draft } from '../types'

export { stripProduct } from './runCheck'

export type ScanFlow = ReturnType<typeof useScanFlow>

const MIN_SEARCH_MS = 1500

/** Nach einem Update fehlen die Programmteile der alten Version auf dem Server („Importing a module script failed“). */
export const OUTDATED = 'Es gibt eine neue Version der App. Bitte die App neu laden – deine Fotos werden danach erneut gebraucht.'

let modules: Promise<{ decodeBarcode: typeof import('./barcode').decodeBarcode; recognizeText: typeof import('./ocr').recognizeText }> | null = null
/**
 * Barcode-Leser und Texterkennung laden. Wird schon beim App-Start angestoßen, damit sie auch nach einem
 * Update (neue Dateinamen auf dem Server) noch aus der geladenen Version kommen.
 */
export function loadCheckModules() {
  modules ??= Promise.all([import('./barcode'), import('./ocr')])
    .then(([b, o]) => ({ decodeBarcode: b.decodeBarcode, recognizeText: o.recognizeText }))
    .catch((e: unknown) => {
      modules = null
      throw /module script|dynamically imported module|Failed to fetch/i.test(String(e)) ? new Error(OUTDATED) : e
    })
  return modules
}

const INITIAL: ProgressStep[] = (['datenbank', 'foto', 'hersteller', 'openfoodfacts', 'abgleich'] as const).map((id, i) => ({
  id,
  label: STEP_LABELS[id],
  state: i === 0 ? 'läuft' : 'wartet',
}))

/** Eine Prüfung. Mehrere können gleichzeitig laufen (Warteschlange), während schon das nächste Produkt gescannt wird. */
export interface CheckJob {
  id: number
  /** Kurzbezeichnung für die Liste: Barcode oder „Produkt n“, nach dem Ergebnis der Produktname */
  label: string
  files: File[]
  barcode: string
  steps: ProgressStep[]
  draft: Draft | null
  error: string | null
  /** schon einmal geöffnet (dann kein „neu“-Punkt mehr) */
  seen: boolean
  /** Startzeit (für „Produkt von 14:32“) */
  startedAt: number
}

/**
 * Prüf-Ablauf: aktuelle Eingabe (Fotos, Barcode) und die laufenden/fertigen Prüfungen.
 * `onDraft` meldet ein Ergebnis der Prüfung, auf die der Nutzer gerade wartet.
 */
export function useScanFlow(onDraft: (d: Draft, jobId: number) => boolean) {
  const [files, setFiles] = useState<File[]>([])
  const [barcode, setBarcode] = useState('')
  const [jobs, setJobs] = useState<CheckJob[]>([])
  /** Prüfung, deren Suche der Nutzer gerade anschaut (Schritt 3); `null`: er scannt/fotografiert */
  const [watching, setWatching] = useState<number | null>(null)
  const watchingRef = useRef<number | null>(null)
  watchingRef.current = watching
  const nextId = useRef(0)

  const patch = (id: number, p: Partial<CheckJob>) => setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...p } : j)))
  const watched = jobs.find((j) => j.id === watching) ?? null
  const busy = Boolean(watched && !watched.draft && !watched.error)
  const canStart = files.length > 0 || barcode.trim().length > 0

  async function run(job: CheckJob, carry: { name?: string | null; brand?: string | null; website?: string | null } = {}) {
    setJobs((js) => [...js, job])
    const started = Date.now()
    try {
      // Texterkennung und Barcode-Leser sind groß – erst bei Bedarf laden.
      const { decodeBarcode, recognizeText } = await loadCheckModules()
      const draft = await runCheck(
        {
          decodeBarcode,
          recognizeText,
          getByBarcode: (code) => repository.getByBarcode(code),
          lookupOpenFoodFacts,
          lookupManufacturer,
          readLabel,
        },
        { files: job.files, barcode: job.barcode, ...carry },
        (steps) => patch(job.id, { steps }),
      )
      // Den Such-Bildschirm mindestens kurz zeigen, damit er nicht nur aufblitzt
      const rest = MIN_SEARCH_MS - (Date.now() - started)
      if (rest > 0) await new Promise((r) => setTimeout(r, rest))
      const label = [draft.input.name, draft.input.brand].filter(Boolean).join(' · ') || job.label
      // Nur wer gerade wartet und noch beim Prüfen ist, bekommt das Ergebnis sofort gezeigt
      const seen = watchingRef.current === job.id && onDraft(draft, job.id)
      if (watchingRef.current === job.id) setWatching(null)
      setJobs((js) => js.map((j) => (j.id === job.id ? { ...j, draft, label, seen } : j)))
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      if (watchingRef.current === job.id) {
        // Wer wartet, landet wieder bei den Fotos – mit denselben Fotos zum erneuten Versuch
        setFiles(job.files)
        setBarcode(job.barcode)
        setWatching(null)
        setJobs((js) => js.filter((j) => j.id !== job.id))
        setLastError(error)
      } else patch(job.id, { error })
    }
  }

  const [lastError, setLastError] = useState<string | null>(null)

  function newJob(input: { files: File[]; barcode: string }): CheckJob {
    const id = ++nextId.current
    return {
      id,
      label: input.barcode
        ? `Barcode ${input.barcode}`
        : `Produkt von ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`,
      startedAt: Date.now(),
      files: input.files,
      barcode: input.barcode,
      steps: INITIAL,
      draft: null,
      error: null,
      seen: false,
    }
  }

  /** Startet die Suche mit den aktuellen Fotos/Barcode und leert die Eingabe für das nächste Produkt. */
  function start() {
    if (!canStart) return
    const job = newJob({ files, barcode })
    track('check_started', { photos: files.length, barcode: Boolean(barcode) })
    setLastError(null)
    setWatching(job.id)
    setFiles([])
    setBarcode('')
    void run(job)
  }

  /** Prüft noch einmal mit den Fotos einer Prüfung plus weiteren (aus der Ergebnisseite). */
  function addPhotos(fromJob: number | null, more: File[], carry: { barcode: string | null; name: string | null; brand: string | null; website?: string | null }) {
    if (more.length === 0) return
    const before = jobs.find((j) => j.id === fromJob)
    const job = newJob({ files: [...(before?.files ?? []), ...more], barcode: carry.barcode ?? '' })
    if (fromJob !== null) setJobs((js) => js.filter((j) => j.id !== fromJob))
    setWatching(job.id)
    void run(job, { name: carry.name, brand: carry.brand, website: carry.website })
  }

  /** Nicht mehr auf die Suche warten: Sie läuft weiter, das Ergebnis erscheint in der Liste. */
  function continueInBackground() {
    setWatching(null)
  }

  /** Prüfung verwerfen (abbrechen oder nach dem Speichern/Verwerfen aus der Liste nehmen). */
  function remove(id: number) {
    setJobs((js) => js.filter((j) => j.id !== id))
    if (watchingRef.current === id) setWatching(null)
  }

  /** Laufende Suche abbrechen: zurück zu den Fotos, die Fotos bleiben. */
  function cancel() {
    const j = watched
    if (!j) return
    remove(j.id)
    setFiles(j.files)
    setBarcode(j.barcode)
  }

  /** Fehlgeschlagene Prüfung mit denselben Fotos noch einmal starten (läuft im Hintergrund). */
  function retry(id: number) {
    const j = jobs.find((x) => x.id === id)
    if (!j) return
    setJobs((js) => js.filter((x) => x.id !== id))
    void run({ ...newJob({ files: j.files, barcode: j.barcode }), label: j.label })
  }

  function markSeen(id: number) {
    patch(id, { seen: true })
  }

  /** Eingabe für ein neues Produkt leeren. */
  function reset() {
    setFiles([])
    setBarcode('')
    setLastError(null)
  }

  return {
    files,
    setFiles,
    barcode,
    setBarcode,
    jobs,
    watched,
    steps: busy ? (watched?.steps ?? null) : null,
    error: lastError,
    busy,
    canStart,
    start,
    addPhotos,
    continueInBackground,
    cancel,
    retry,
    remove,
    markSeen,
    reset,
  }
}
