import type { ReactNode } from 'react'
import { STATUS_META, type Classification } from '../lib/classify'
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
}: {
  result: Classification
  onClose?: () => void
  /** steht zwischen Urteil und Begründung (z. B. welches Produkt) */
  children?: ReactNode
  /** Zertifizierungslogo bestätigt: Abzeichen „Mit Zertifikat“ bei „Glutenfrei laut Hersteller“ */
  certified?: boolean
}) {
  const meta = STATUS_META[result.status]
  return (
    <>
      <section className={`banner st-${result.status}`} aria-label="Einstufung">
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
        </div>
      </section>
      {children}
      <section className="card evidence" aria-label="Begründung">
        <h3 className="label">Warum?</h3>
        <ul>
          {result.explanation.map((item, i) => (
            <li key={i}>
              <span>{item.text}</span>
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
