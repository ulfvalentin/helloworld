import type { GlutenStatus } from '../types'

const SHIELD = 'M12 1.5 L21 5 V12 C21 18 17 21.5 12 23 C7 21.5 3 18 3 12 V5 Z'

/**
 * Symbol je Einstufung (Schild-Familie, Füllgrad = Sicherheit):
 * volles Schild ✓ sicher glutenfrei (grün) · leeres Schild mit Pfeil ↻ bitte erneuern (orange) ·
 * Kreis ? nicht sicher bewertbar (blaugrau) · volles Schild ✕ Gluten (rot).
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
      {status === 'verified_gluten_free' && (
        <path d="M7.5 12.5 l3 3 l6 -6.5" stroke="var(--s-mark)" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {status === 'contains_gluten' && <path d="M8.5 8.5 l7 7 M15.5 8.5 l-7 7" stroke="var(--s-mark)" strokeWidth="2.6" strokeLinecap="round" />}
      {status === 'renew_gluten_free' && (
        <path d="M15.6 10.2 A4.2 4.2 0 1 0 16.2 14 M16.2 7.6 v3 h-3" stroke="var(--s-line)" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  )
}
