import type { CheckContext } from './lib/runCheck'

export type GlutenStatus =
  // Die Schlüssel entsprechen den Werten der Datenbank (enum gluten_status) und bleiben bewusst
  // stabil; die sichtbaren Namen stehen in STATUS_META (classify.ts).
  | 'verified_gluten_free' // Stufe 1 „Sicher glutenfrei“ (1a Hersteller, 1b Logo, 1c Spuren ohne Gluten, 1d Hersteller-Regel), 6 Monate
  | 'renew_gluten_free' // Stufe 2 „Glutenfrei – bitte erneuern“: war Stufe 1, länger als 6 Monate her
  | 'unknown' // Stufe 3 „Nicht sicher bewertbar“: Quelle widerspricht, Liste unsicher, keine Liste, nichts bestätigt
  | 'contains_gluten' // Stufe 4 „Gluten“: Zutat, Spurenhinweis mit Gluten oder Absage des Herstellers

export interface ManufacturerConfirmation {
  id: string
  product_id: string
  /** ISO-Datum (YYYY-MM-DD) der Herstellerantwort */
  confirmed_at: string
  confirms_gluten_free: boolean
  /** Ansprechpartner und seine E-Mail-Adresse (getrennt); `contact` enthält weitere Angaben wie Funktion oder Telefon */
  contact_name?: string | null
  contact_email?: string | null
  /** Domain des Herstellers/Händlers, der geantwortet hat (z. B. „wankwai.de“) */
  contact_domain?: string | null
  contact: string | null
  note: string | null
  /** Freigabe durch einen Admin; `null` = wartet (fehlt bei alter Datenbank = gilt als freigegeben) */
  approved_at?: string | null
  created_at: string
}

export interface Product {
  id: string
  barcode: string | null
  name: string | null
  brand: string | null
  ingredients_text: string | null
  label_text: string | null
  /** Zertifizierungslogo (z. B. durchgestrichene Ähre / AOECS) auf der Verpackung */
  certified_label: boolean
  certification_note: string | null
  image_url: string | null
  status: GlutenStatus
  status_reasons: string[]
  created_at: string
  updated_at: string
  /** Wann die Produktangaben zuletzt per Scan/Import eingetragen wurden (fehlt bei älteren Einträgen → `updated_at`) */
  info_updated_at?: string | null
  /** Hersteller/Händler, der Auskunft gibt: Domain als eindeutiges Merkmal und E-Mail für Rückfragen */
  contact_domain?: string | null
  contact_email?: string | null
  /** Freigabe durch einen Admin für 1c/1d; `null` = steht aus (fehlt bei alter Datenbank) */
  released_at?: string | null
  released_by?: string | null
  /** berechnet, nicht gespeichert: „Neues Produkt, Überprüfung ausstehend“ */
  pending_release?: boolean
  /** Wann ein Admin das Produkt kontrolliert hat; `null` = neu, wartet auf Kontrolle (fehlt bei alter Datenbank) */
  reviewed_at?: string | null
  /** Seite beim Hersteller/Händler, auf der die Angaben gefunden wurden */
  source_url?: string | null
  confirmations: ManufacturerConfirmation[]
}

export type ProductInput = Omit<
  Product,
  'id' | 'created_at' | 'updated_at' | 'info_updated_at' | 'confirmations' | 'status' | 'status_reasons'
>

export type ConfirmationInput = Omit<ManufacturerConfirmation, 'id' | 'product_id' | 'created_at'>

/** Die Quellen jeder Prüfung. */
export type IngredientSource = 'foto' | 'datenbank' | 'hersteller' | 'openfoodfacts'
export type SourceId = IngredientSource

/** Woher stammt die Zutatenliste, und wie verlässlich ist sie? */
export interface IngredientInfo {
  source: IngredientSource | null
  trusted: boolean
  /** Seite des Herstellers, falls von dort */
  url: string | null
  /** false: Zutaten stammen von einem sehr ähnlichen, nicht exakt demselben Produkt */
  exact?: boolean
  /** Ergebnis der automatischen Suche auf der Hersteller-Website */
  lookup: 'found' | 'not-found' | 'unavailable' | 'skipped'
  message: string | null
}

/** Eine Zutatenliste aus einer der Quellen. */
export interface SourceList {
  source: SourceId
  text: string
  items: string[]
  /** Foto: „unsicher“, wenn viele Wörter schlecht lesbar waren */
  quality: 'gut' | 'unsicher'
  url?: string | null
  /** Hersteller-Website: false, wenn nicht nachweislich dasselbe Produkt */
  exact?: boolean
  /** Angaben stammen von einer Händler- statt der Herstellerseite */
  retailer?: boolean
}

/** Was eine Quelle bei der Prüfung ergeben hat. */
export interface StepReport {
  source: SourceId
  status: 'found' | 'none' | 'error' | 'skipped'
  summary: string
  url?: string | null
}

export interface CheckNote {
  level: 'warn' | 'info'
  text: string
}

/** Wer/was ist das Produkt – mit der Quelle jeder Angabe. */
export interface Identity {
  name: string | null
  brand: string | null
  /** Firma laut Verpackung („Theodor Kattus GmbH“) */
  company: string | null
  barcode: string | null
  from: { name?: string; brand?: string; company?: string; barcode?: string }
}

export interface Reconciliation {
  status: 'consistent' | 'differs' | 'single' | 'none'
  summary: string
}

/** Ergebnis der Prüfung über alle Quellen. */
export interface CheckReport {
  identity: Identity
  steps: StepReport[]
  lists: SourceList[]
  chosen: SourceId | null
  reconciliation: Reconciliation
  notes: CheckNote[]
}

/** Ergebnis der Analyse, bevor es gespeichert wird. */
export interface Draft {
  input: ProductInput
  existing: Product | null
  /** Erkannter Text der Fotos (aufgeräumt), für die Scan-Historie */
  ocrText: string | null
  sources: string[]
  ingredients: IngredientInfo
  /** Webadressen von der Verpackung */
  websites: string[]
  /** Sicher gelesene Zutatenwörter, um das Produkt im Netz wiederzuerkennen */
  hints: string[]
  check: CheckReport
  /** Gesammelte Rohdaten der Prüfung: Daraus lässt sich der Abgleich neu berechnen (z. B. nach „Hersteller-Website prüfen“) */
  context: CheckContext
  /** Die Hersteller-Seite sagt eindeutig, dass dieses Produkt glutenfrei ist (zählt wie eine Herstellerbestätigung) */
  websiteClaim?: { statement: string; url: string; /** Verneinung („Gluten kann nicht garantiert werden“) */ denied?: boolean } | null
}
