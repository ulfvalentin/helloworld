import type { GlutenStatus } from '../types'
import { CheckIcon, CircleHelpIcon, InfoIcon, ShieldCheckIcon, TriangleAlertIcon, XIcon } from './icons'

/** Symbol je Einstufung: Schild ✓ sicher · i keine Gluten-Zutat · ! Spuren · ? unbekannt · ✕ Gluten (Status nie nur über Farbe). */
export const STATUS_ICON: Record<GlutenStatus, typeof CheckIcon> = {
  verified_gluten_free: ShieldCheckIcon,
  // kein Häkchen: das steht nur für „sicher lt. Hersteller“ (ShieldCheck)
  unverified_gluten_free: InfoIcon,
  may_contain_gluten: TriangleAlertIcon,
  contains_gluten: XIcon,
  unknown: CircleHelpIcon,
}
