import { useId } from 'react'

/**
 * Wheat Shield Coin: goldene Münze mit Glanzverlauf und einem Funkeln (Vier-Strahlen-Stern) in der Mitte.
 * Mit `value` steht stattdessen die Zahl in der Münze. Weder Schild (Gluten-Bewertung) noch Ähre (Gluten-Symbol).
 */
export function CoinIcon({ size = 24, className, value }: { size?: number; className?: string; value?: number }) {
  const id = useId().replace(/:/g, '')
  const cls = `coin-icon${className ? ` ${className}` : ''}`
  const text = value === undefined ? null : String(value)
  const fontSize = !text ? 0 : text.length <= 2 ? 15 : text.length === 3 ? 12 : 9.5
  return (
    <svg className={cls} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={`g${id}`} x1="5" y1="3" x2="27" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FBE29A" />
          <stop offset="0.45" stopColor="#E8B440" />
          <stop offset="1" stopColor="#B8862A" />
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="15" fill={`url(#g${id})`} stroke="#8A6420" strokeWidth="1.4" />
      <circle cx="16" cy="16" r="11.6" fill="none" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1" />
      {text ? (
        <text x="16" y="16.4" textAnchor="middle" dominantBaseline="central" fontSize={fontSize} fontWeight="900" fill="#1B2B3A" fontFamily="inherit" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {text}
        </text>
      ) : (
        <path d="M16 6.8 L18.3 13.7 L25.2 16 L18.3 18.3 L16 25.2 L13.7 18.3 L6.8 16 L13.7 13.7 Z" fill="#1B2B3A" strokeLinejoin="round" stroke="#1B2B3A" strokeWidth="1" />
      )}
    </svg>
  )
}
