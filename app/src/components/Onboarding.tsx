import { track } from '../lib/track'
import { useEffect, useRef, useState } from 'react'
import { STATUS_META } from '../lib/classify'
import type { GlutenStatus } from '../types'
import { CameraIcon, DatabaseIcon, MailIcon, ScanLineIcon, SearchIcon } from './icons'
import { LogoStacked } from './Logo'
import { StatusIcon } from './statusIcons'

const KEY = 'ws-onboarding-done'

/** Wurde die Einführung schon gesehen? (pro Gerät) */
export function onboardingSeen(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return true
  }
}

const TIERS: GlutenStatus[] = ['verified_gluten_free', 'unverified_gluten_free', 'may_contain_gluten', 'contains_gluten', 'unknown']

/**
 * Einführung bei der ersten Nutzung: vier kurze Seiten mit großen Bildern und wenig Text.
 * „Überspringen“ und „Weiter“ sind immer sichtbar; über das Personen-Menü lässt sie sich wieder öffnen.
 */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const [page, setPage] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [page])

  function finish() {
    track('onboarding_done', { page: page + 1 })
    try {
      localStorage.setItem(KEY, '1')
    } catch {
      // egal
    }
    onDone()
  }

  const pages = [
    {
      title: 'Willkommen bei Wheat Shield',
      body: (
        <>
          <div className="onb-art">
            <LogoStacked />
          </div>
          <p className="lead">Die App hilft dir, Lebensmittel bei Zöliakie schnell einzuschätzen: Enthält das Produkt Gluten – oder ist es sicher?</p>
        </>
      ),
    },
    {
      title: 'Prüfen in drei Schritten',
      body: (
        <ol className="onb-steps">
          <li>
            <ScanLineIcon size={32} />
            <span>
              <strong>Barcode scannen</strong>
              <small>Ist das Produkt schon bekannt, siehst du sofort das Ergebnis.</small>
            </span>
          </li>
          <li>
            <CameraIcon size={32} />
            <span>
              <strong>Zwei Fotos machen</strong>
              <small>Die Zutatenliste und die Adresse des Herstellers auf der Packung.</small>
            </span>
          </li>
          <li>
            <SearchIcon size={32} />
            <span>
              <strong>Die App sucht im Internet</strong>
              <small>Auf der Seite des Herstellers – du kannst währenddessen weiterscannen.</small>
            </span>
          </li>
        </ol>
      ),
    },
    {
      title: 'So liest du das Ergebnis',
      body: (
        <>
          <ul className="onb-tiers">
            {TIERS.map((s) => (
              <li key={s} className={`st-${s}`}>
                <StatusIcon status={s} size={30} />
                <span>
                  <strong>{STATUS_META[s].label}</strong>
                  <small>{STATUS_META[s].sub}</small>
                </span>
              </li>
            ))}
          </ul>
          <p className="small">Nur das grüne Schild mit Haken heißt „sicher“. Im Zweifel zeigt die App die vorsichtigere Stufe.</p>
        </>
      ),
    },
    {
      title: 'Datenbank und Hersteller',
      body: (
        <ul className="onb-steps">
          <li>
            <DatabaseIcon size={32} />
            <span>
              <strong>Alles wird gespeichert</strong>
              <small>Unter „Datenbank“ findest du jedes geprüfte Produkt wieder – für die ganze Familie.</small>
            </span>
          </li>
          <li>
            <MailIcon size={32} />
            <span>
              <strong>Hersteller fragen</strong>
              <small>
                Antwortet ein Hersteller per E-Mail, leite sie an Wheat Shield weiter. Mit seiner Bestätigung wird das Produkt „Glutenfrei laut
                Hersteller“.
              </small>
            </span>
          </li>
        </ul>
      ),
    },
  ]
  const last = page === pages.length - 1
  const p = pages[page]

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onb-title">
      <div className="onb-top">
        <span className="step-count">
          {page + 1} von {pages.length}
        </span>
        {!last && (
          <button type="button" className="text-button" onClick={finish}>
            Überspringen
          </button>
        )}
      </div>
      <div className="onb-content stack" key={page}>
        <h1 id="onb-title" tabIndex={-1} ref={heading}>
          {p.title}
        </h1>
        {p.body}
      </div>
      <div className="onb-bottom stack">
        <div className="onb-dots" aria-hidden="true">
          {pages.map((_, i) => (
            <span key={i} className={i === page ? 'on' : ''} />
          ))}
        </div>
        <button type="button" className="primary" onClick={() => (last ? finish() : setPage(page + 1))}>
          {last ? 'Los geht’s' : 'Weiter'}
        </button>
        {page > 0 && (
          <button type="button" className="text-button" onClick={() => setPage(page - 1)}>
            ‹ Zurück
          </button>
        )}
      </div>
    </div>
  )
}
