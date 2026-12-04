import { track } from '../lib/track'
import { useEffect, useRef, useState } from 'react'
import { STATUS_META } from '../lib/classify'
import type { GlutenStatus } from '../types'
import { CoinIcon } from './CoinIcon'
import { COIN_DAILY_LIMIT, COIN_RULES } from '../lib/coins'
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
  /** Richtung des letzten Seitenwechsels (für die Schiebe-Animation) */
  const [dir, setDir] = useState<'next' | 'back'>('next')
  const touch = useRef<{ x: number; y: number } | null>(null)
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
          <p className="lead">Die App hilft dir einzuschätzen, ob ein Lebensmittel Gluten enthält. Sie ersetzt keine eigene Prüfung beim Einkauf.</p>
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
          <p className="small">Nur das grüne Schild mit Haken heißt: Der Hersteller bestätigt glutenfrei. Alles andere ist Vorsicht.</p>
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
    {
      title: 'Sammle Coins',
      body: (
        <>
          <div className="onb-art">
            <CoinIcon size={120} className="coin-spin" />
          </div>
          <ul className="onb-steps">
            <li>
              <span className="onb-coin-badge">+{COIN_RULES.scan}</span>
              <span>
                <strong>Neues Produkt prüfen</strong>
                <small>Für jedes neue Produkt, das du speicherst, bekommst du einen Wheat Shield Coin (bis zu {COIN_DAILY_LIMIT} pro Tag).</small>
              </span>
            </li>
            <li>
              <span className="onb-coin-badge">+{COIN_RULES.email}</span>
              <span>
                <strong>Hersteller-Mail weiterleiten</strong>
                <small>Wird sie von einem Admin übernommen, gibt es {COIN_RULES.email} Coins.</small>
              </span>
            </li>
          </ul>
          <p className="small">Deinen Stand siehst du immer oben auf der Startseite.</p>
        </>
      ),
    },
  ]
  const last = page === pages.length - 1
  const p = pages[page]
  const go = (to: number) => {
    if (to < 0 || to >= pages.length) return
    setDir(to > page ? 'next' : 'back')
    setPage(to)
  }
  // Wischen: nach links = weiter, nach rechts = zurück (nur bei überwiegend waagerechter Bewegung)
  const onTouchStart = (e: React.TouchEvent) => {
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current
    touch.current = null
    if (!s) return
    const dx = e.changedTouches[0].clientX - s.x
    const dy = e.changedTouches[0].clientY - s.y
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return
    if (dx < 0) last ? undefined : go(page + 1)
    else go(page - 1)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(page + 1)
      if (e.key === 'ArrowLeft') go(page - 1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onb-title" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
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
      <div className={`onb-content stack ${dir === 'next' ? 'slide-next' : 'slide-back'}`} key={page}>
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
        <button type="button" className="primary" onClick={() => (last ? finish() : go(page + 1))}>
          {last ? 'Los geht’s' : 'Weiter'}
        </button>
        {page > 0 && (
          <button type="button" className="text-button" onClick={() => go(page - 1)}>
            ‹ Zurück
          </button>
        )}
      </div>
    </div>
  )
}
