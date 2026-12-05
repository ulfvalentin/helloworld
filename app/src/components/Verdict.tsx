import type { ReactNode } from 'react'
import { PROVISIONAL_META, STATUS_META, type Classification } from '../lib/classify'
import { XIcon } from './icons'
import { StatusIcon } from './statusIcons'

/**
 * Ergebnis-Banner (volle Breite, Farbe der Statusstufe, Symbolkreis, Urteil, eine Unterzeile) und darunter die
 * Beleg-Karte mit den gefundenen Wörtern. Das Urteil wird per aria-live angesagt.
 */
export function Verdict({
  result,
  onClose,
  children,
  certified = false,
  head,
  alert,
}: {
  result: Classification
  onClose?: () => void
  /** steht zwischen Urteil und Begründung (z. B. welches Produkt) */
  children?: ReactNode
  /** Zertifizierungslogo bestätigt: Abzeichen „Mit Zertifikat“ bei „Glutenfrei laut Hersteller“ */
  certified?: boolean
  /** Kopfzeile im Banner (Produktfoto, Name, Marke) */
  head?: ReactNode
  /** wichtiger Zusatz im Banner, z. B. „Angaben älter als 6 Monate“ */
  alert?: ReactNode
}) {
  const meta = result.provisional ? { ...STATUS_META[result.status], ...PROVISIONAL_META } : STATUS_META[result.status]
  return (
    <>
      <section className={`banner st-${result.status}${head ? ' with-head' : ''}`} aria-label="Einstufung">
        {head && <div className="banner-head">{head}</div>}
        {onClose && (
          <button type="button" className="icon-button banner-close" aria-label="Schließen" onClick={onClose}>
            <XIcon size={22} />
          </button>
        )}
        <span className="banner-icon">
          <StatusIcon status={result.status} size={64} />
        </span>
        <div role="status" aria-live="polite">
          <p className="verdict">{meta.label}</p>
          <p className="banner-sub">{meta.sub}</p>
          {certified && result.status === 'verified_gluten_free' && <span className="cert-badge">Mit Zertifikat</span>}
          {alert && <div className="banner-alert">{alert}</div>}
        </div>
      </section>
      {children}
      <section className="card evidence" aria-label="Begründung">
        <h3 className="label">Warum?</h3>
        <ul>
          {result.explanation.filter((item) => !/^Für „Sicher glutenfrei“/.test(item.text)).map((item, i) => (
            <li key={i}>
              <span>{germanDates(item.text)}</span>
              {item.words && item.words.length > 0 && (
                <span className="found-words">
                  {item.words.map((w) => (
                    <mark key={w.word} className={`tone-${meta.tone === 'danger' ? 'danger' : 'warn'}`}>
                      {w.word}
                      {w.cereal.toLowerCase() !== w.word.toLowerCase() && <small> ({w.cereal})</small>}
                    </mark>
                  ))}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

/** „2026-11-20“ → „20.11.2026“ (überall, wo Daten im Text stehen) */
export function germanDates(text: string): string {
  return text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3.$2.$1')
}
