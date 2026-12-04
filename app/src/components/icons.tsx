// Alle Icons der App: flach, einfarbig (erben die Textfarbe), Linienstärke 2 auf 24-px-Raster.
// Regeln: public/brand/BRAND.md → „Icons“. Keine Emojis, keine mehrfarbigen Icons.
import {
  ArrowLeft,
  Camera,
  Copy,
  Check,
  Clock,
  CircleCheck,
  CircleHelp,
  Database,
  ExternalLink,
  House,
  ImageUp,
  Info,
  LoaderCircle,
  Mail,
  Minus,
  Pencil,
  ScanLine,
  Search,
  ShieldCheck,
  TriangleAlert,
  User,
  UserPlus,
  Wheat,
  X,
  type LucideProps,
} from 'lucide-react'
import type { ComponentType } from 'react'

type IconComponent = ComponentType<LucideProps>

function icon(Base: IconComponent): IconComponent {
  return function Icon({ className, ...props }) {
    return <Base size="1.15em" strokeWidth={2} aria-hidden="true" className={`icon${className ? ` ${className}` : ''}`} {...props} />
  }
}

export const ArrowLeftIcon = icon(ArrowLeft)
export const CameraIcon = icon(Camera)
export const ClockIcon = icon(Clock)
export const CopyIcon = icon(Copy)
export const HouseIcon = icon(House)
export const UserPlusIcon = icon(UserPlus)
export const CheckIcon = icon(Check)
export const CircleCheckIcon = icon(CircleCheck)
export const CircleHelpIcon = icon(CircleHelp)
export const DatabaseIcon = icon(Database)
export const ExternalLinkIcon = icon(ExternalLink)
export const ImageUpIcon = icon(ImageUp)
export const InfoIcon = icon(Info)
export const LoaderIcon = icon(LoaderCircle)
export const MailIcon = icon(Mail)
export const MinusIcon = icon(Minus)
export const PencilIcon = icon(Pencil)
export const ScanLineIcon = icon(ScanLine)
export const SearchIcon = icon(Search)
export const ShieldCheckIcon = icon(ShieldCheck)
export const TriangleAlertIcon = icon(TriangleAlert)
export const UserIcon = icon(User)
// Normales Weizen-Symbol für „Enthält Gluten“. Das durchgestrichene Weizen-Symbol („Crossed Grain“) ist
// eine geschützte Marke und wird nirgends verwendet (siehe BRAND.md).
export const WheatIcon = icon(Wheat)
export const XIcon = icon(X)
