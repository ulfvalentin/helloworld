import { supabase } from './supabase'

/** Was in der Nutzungsstatistik gezählt wird. */
export type UsageEvent =
  | 'app_open'
  | 'check_started'
  | 'check_result'
  | 'check_saved'
  | 'check_discarded'
  | 'barcode_found_in_db'
  | 'db_search'
  | 'product_viewed'
  | 'manufacturer_inquiry'
  | 'email_reviewed'
  | 'confirmation_saved'
  | 'onboarding_done'
  | 'install_clicked'
  | 'feedback_sent'
  | 'note_added'

/**
 * Ereignis für die Nutzungsstatistik speichern (Tabelle usage_events). Läuft im Hintergrund und darf nie stören:
 * ohne Anmeldung, ohne Tabelle oder bei Fehlern passiert einfach nichts.
 */
export function track(event: UsageEvent, props: Record<string, string | number | boolean | null> = {}): void {
  if (!supabase) return
  void (async () => {
    const user = (await supabase!.auth.getSession()).data.session?.user
    if (!user) return
    await supabase!.from('usage_events').insert({ event, props, user_id: user.id })
  })().catch(() => undefined)
}
