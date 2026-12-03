import { STATUS_META } from '../lib/classify'
import type { GlutenStatus } from '../types'
import { StatusIcon } from './statusIcons'

/** Status-Chip (Symbol + Wort, nie nur Farbe) für Listen. Das große Ergebnis zeigt Verdict. */
export function StatusBadge({ status, long = false }: { status: GlutenStatus; /** volle Bezeichnung wie im Banner */ long?: boolean }) {
  const meta = STATUS_META[status]
  return (
    <span className={`chip-status st-${status}`}>
      <StatusIcon status={status} size={20} /> {long ? meta.label : meta.short}
    </span>
  )
}
