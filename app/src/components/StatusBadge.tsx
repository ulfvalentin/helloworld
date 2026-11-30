import { STATUS_META } from '../lib/classify'
import type { GlutenStatus } from '../types'
import { STATUS_ICON } from './statusIcons'

/** Status-Chip (Symbol + Wort, nie nur Farbe) für Listen. Das große Ergebnis zeigt Verdict. */
export function StatusBadge({ status, long = false }: { status: GlutenStatus; /** volle Bezeichnung wie im Banner */ long?: boolean }) {
  const meta = STATUS_META[status]
  const Icon = STATUS_ICON[status]
  return (
    <span className={`chip-status tone-${meta.tone}`}>
      <Icon size={16} /> {long ? meta.label : meta.short}
    </span>
  )
}
