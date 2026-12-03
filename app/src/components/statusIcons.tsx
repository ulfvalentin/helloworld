import type { GlutenStatus } from '../types'

const SHIELD = 'M12 1.5 L21 5 V12 C21 18 17 21.5 12 23 C7 21.5 3 18 3 12 V5 Z'

/**
 * Symbol je Einstufung (Schild-Familie, Füllgrad = Sicherheit):
 * volles Schild ✓ glutenfrei lt. Hersteller · halbes Schild keine Gluten-Zutat (nicht bestätigt) ·
 * leeres Schild ! Spuren · volles Schild ✕ enthält Gluten · Kreis ? unbekannt (keine Stufe, fehlendes Wissen).
 * Farben kommen aus den CSS-Variablen der Klasse `st-<status>` (hell/dunkel). Status nie nur über Farbe:
 * Füllung und Innenzeichen unterscheiden sich immer.
 */
export function StatusIcon({ status, size = 20 }: { status: GlutenStatus; size?: number }) {
  const stroke = size < 28 ? 2 : 1.6
  const common = { width: size, height: size, 'aria-hidden': true as const, className: 'status-icon' }
  if (status === 'unknown')
    return (
      <svg {...common} viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="10.5" fill="var(--s-soft)" stroke="var(--s-line)" strokeWidth={stroke} />
        <text x="12" y="16.6" fontSize="13" fontWeight="800" textAnchor="middle" fill="var(--s-line)">
          ?
        </text>
      </svg>
    )
  const id = `clip-${status}-${size}`
  return (
    <svg {...common} viewBox="0 0 24 24.5">
      <defs>
        <clipPath id={id}>
          <path d={SHIELD} />
        </clipPath>
      </defs>
      <path d={SHIELD} fill="var(--s-paper)" stroke="var(--s-line)" strokeWidth={stroke} strokeLinejoin="round" />
      {(status === 'verified_gluten_free' || status === 'contains_gluten') && (
        <rect x="0" y="0" width="24" height="24.5" fill="var(--s-line)" clipPath={`url(#${id})`} />
      )}
      {status === 'unverified_gluten_free' && <rect x="0" y="12.25" width="24" height="12.3" fill="var(--s-line)" clipPath={`url(#${id})`} />}
      {status === 'verified_gluten_free' && (
        <path d="M7.5 12.5 l3 3 l6 -6.5" stroke="var(--s-mark)" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {status === 'contains_gluten' && <path d="M8.5 8.5 l7 7 M15.5 8.5 l-7 7" stroke="var(--s-mark)" strokeWidth="2.6" strokeLinecap="round" />}
      {status === 'may_contain_gluten' && (
        <>
          <path d="M12 7.5 v6.5" stroke="var(--s-line)" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="12" cy="17.3" r="1.5" fill="var(--s-line)" />
        </>
      )}
    </svg>
  )
}
