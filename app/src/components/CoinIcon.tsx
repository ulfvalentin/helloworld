/**
 * Wheat Shield Coin: goldene Münze mit „W“. Weder Schild (steht für die Gluten-Bewertung) noch Ähre (Gluten-Symbol).
 * Flach wie die übrigen Symbole.
 */
export function CoinIcon({ size = 24, className }: { size?: number; className?: string }) {
  const cls = `coin-icon${className ? ` ${className}` : ''}`
  // Kleine Münzen (bis 48 px): dunkler Rand; große: zusätzlich ein feiner innerer Ring. Beide mit „W“ statt Schild,
  // damit die Münze nie wie ein Sicherheits-Symbol (Schild) aussieht.
  const big = size > 48
  return (
    <svg className={cls} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="14.5" fill="#E0A93B" stroke="#7A5A1A" strokeWidth="2.2" />
      {big && <circle cx="16" cy="16" r="11.4" fill="none" stroke="#B8862A" strokeWidth="1.2" />}
      <path d="M8.6 10.6 L12.3 21.6 L16 13.8 L19.7 21.6 L23.4 10.6" fill="none" stroke="#1B2B3A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
