import { useEffect, useRef, useState } from 'react'
import { CONFIRMATION_VALID_MONTHS, STATUS_META } from '../lib/classify'
import type { GlutenStatus } from '../types'
import { InfoIcon, XIcon } from './icons'
import { StatusIcon } from './statusIcons'

const TIERS: { status: GlutenStatus; when: string }[] = [
  {
    status: 'verified_gluten_free',
    when: `Keine Zutat enthält von Natur aus Gluten, und eines davon trifft zu: der Hersteller hat Glutenfreiheit bestätigt, ein Glutenfrei-Logo ist auf der Packung, auf der Packung stehen Spuren anderer Lebensmittel, aber nicht von Gluten (von einem Admin freigegeben), oder der Hersteller gibt Spuren immer an und es steht keiner drauf (von einem Admin freigegeben). Gilt höchstens ${CONFIRMATION_VALID_MONTHS} Monate.`,
  },
  {
    status: 'renew_gluten_free',
    when: `Das Produkt war schon einmal sicher glutenfrei, die Prüfung ist aber mehr als ${CONFIRMATION_VALID_MONTHS} Monate her. Dann bitte noch einmal scannen oder fotografieren.`,
  },
  {
    status: 'unknown',
    when: 'Die Zutatenliste fehlt oder war nicht sicher lesbar, die Quellen widersprechen sich, oder der Hersteller hat Glutenfreiheit nicht bestätigt. Bitte die Packung selbst prüfen.',
  },
  {
    status: 'contains_gluten',
    when: 'In der Zutatenliste steht eine glutenhaltige Zutat (z. B. Weizen, Gerste, Roggen, Dinkel, Malz oder Hafer ohne Glutenfrei-Kennzeichnung), auf der Packung steht ein Spurenhinweis mit Gluten, oder der Hersteller hat Glutenfreiheit abgelehnt.',
  },
]

/** Kleiner Info-Knopf: erklärt, wie die App Produkte einstuft. */
export function StatusInfo() {
  const [open, setOpen] = useState(false)
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    close.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <>
      <button type="button" className="icon-button info-button" aria-label="So bewertet die App" onClick={() => setOpen(true)}>
        <InfoIcon size={24} />
      </button>
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="card stack dialog info-dialog" role="dialog" aria-modal="true" aria-labelledby="status-info-title" onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 id="status-info-title">So bewertet die App</h2>
              <button ref={close} type="button" className="icon-button" aria-label="Schließen" onClick={() => setOpen(false)} style={{ flex: 'none' }}>
                <XIcon size={22} />
              </button>
            </div>
            <p>Die App prüft der Reihe nach und nimmt die erste Stufe, die zutrifft. Entscheidend ist die Zutatenliste – Werbeaussagen wie „glutenfrei“ allein reichen nicht.</p>
            <ul className="info-tiers">
              {TIERS.map((t) => (
                <li key={t.status} className={`st-${t.status}`}>
                  <StatusIcon status={t.status} size={32} />
                  <span>
                    <strong>{STATUS_META[t.status].label}</strong>
                    <small>{t.when}</small>
                  </span>
                </li>
              ))}
            </ul>
            <h3>Gut zu wissen</h3>
            <ul className="info-notes">
              <li>Im Zweifel gilt die vorsichtigere Stufe: Widersprechen sich die Quellen, heißt es „Nicht sicher bewertbar“.</li>
              <li>Quellen in dieser Reihenfolge: Hersteller-Website, Foto der Verpackung, Händlerseite, Open Food Facts.</li>
              <li>Hafer verträgt nicht jeder mit Zöliakie – auch glutenfreien nicht.</li>
              <li>Angaben älter als {CONFIRMATION_VALID_MONTHS} Monate: Das Produkt bitte neu prüfen, Rezepturen ändern sich.</li>
            </ul>
            <button type="button" className="primary" onClick={() => setOpen(false)}>
              Verstanden
            </button>
          </div>
        </div>
      )}
    </>
  )
}
