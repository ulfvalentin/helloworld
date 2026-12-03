import { WheatIcon } from './icons'

/**
 * Lade-Animation der Internet-Suche: Das Wheat-Shield-Schild (Markenzeichen) steht in der Mitte, ein goldener
 * Such-Ring kreist darum. Von außen fliegen Weizenähren heran, prallen am Schild ab und verpuffen mit einem
 * kleinen Funken – „das Schild hält Gluten fern“. Kein Nachbau des geschützten Crossed-Grain-Zeichens.
 * Bei „Bewegung reduzieren“ bleibt nur ein ruhig pulsierendes Schild.
 */
export function SearchShield() {
  const ears = [0, 1, 2]
  return (
    <div className="search-shield" aria-hidden="true">
      <span className="ss-ring" />
      {ears.map((i) => (
        <span key={i} className={`ss-ear ss-ear-${i}`}>
          <WheatIcon size={34} strokeWidth={2.5} />
        </span>
      ))}
      <svg className="ss-shield" viewBox="0 0 100 120" width="72" height="86">
        <defs>
          <mask id="ss-m" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="120">
            <rect width="100" height="120" fill="#fff" />
            <path d="M73 22 L28 98" stroke="#000" strokeWidth="14" strokeLinecap="round" />
          </mask>
        </defs>
        <path d="M50 4 L92 18 V58 C92 86 74 104 50 116 C26 104 8 86 8 58 V18 Z" fill="#FFFFFF" stroke="#1B2A3A" strokeWidth="3" />
        <path d="M50 4 L8 18 V58 C8 86 26 104 50 116 Z" fill="#E0A93B" />
        <g mask="url(#ss-m)" fill="#1B2A3A">
          <path d="M50 34 V100" stroke="#1B2A3A" strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="50" cy="26" rx="5.8" ry="10.5" />
          <ellipse cx="42.5" cy="44" rx="5.8" ry="10.5" transform="rotate(-32 42.5 44)" />
          <ellipse cx="57.5" cy="44" rx="5.8" ry="10.5" transform="rotate(32 57.5 44)" />
          <ellipse cx="42.5" cy="62" rx="5.8" ry="10.5" transform="rotate(-32 42.5 62)" />
          <ellipse cx="57.5" cy="62" rx="5.8" ry="10.5" transform="rotate(32 57.5 62)" />
        </g>
        <path d="M73 22 L28 98" stroke="#1B2A3A" strokeWidth="6.5" strokeLinecap="round" />
      </svg>
    </div>
  )
}
