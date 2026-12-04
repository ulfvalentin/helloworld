import { useEffect, useState } from 'react'
import { supabase } from './supabase'

/** Wheat Shield Coins: +1 für jedes neu angelegte Produkt, +10 für eine übernommene Hersteller-Mail (vergibt die Datenbank). */
export const COIN_RULES = { scan: 1, email: 10 } as const
/** Höchstens so viele Produkt-Coins pro Nutzer und Tag (gegen Spam-Produkte; die Datenbank setzt das durch) */
export const COIN_DAILY_LIMIT = 10

export interface CoinEvent {
  id: string
  amount: number
  reason: 'scan' | 'email'
  created_at: string
}

export interface Coins {
  total: number
  events: CoinEvent[]
}

export const coinLabel = (e: Pick<CoinEvent, 'reason'>) => (e.reason === 'email' ? 'Hersteller-Mail übernommen' : 'Neues Produkt geprüft')

const DEMO = 'ws-demo-coins'
const SEEN = 'ws-coins-seen'
const demoEvents = (): CoinEvent[] => {
  try {
    return JSON.parse(localStorage.getItem(DEMO) ?? '[]') as CoinEvent[]
  } catch {
    return []
  }
}

/** Demo ohne Datenbank: Coins im Browser vergeben (mit Datenbank macht das ein Trigger). */
export function demoAward(reason: CoinEvent['reason'], ref: string) {
  if (supabase) return
  const id = `${reason}:${ref}`
  const all = demoEvents()
  if (all.some((e) => e.id === id)) return
  try {
    localStorage.setItem(DEMO, JSON.stringify([{ id, amount: COIN_RULES[reason], reason, created_at: new Date().toISOString() }, ...all]))
  } catch {
    // egal
  }
}

/** Kontostand und letzte Ereignisse; `null`, wenn die Coin-Tabelle noch fehlt (Migration nicht ausgeführt). */
export async function loadCoins(): Promise<Coins | null> {
  if (!supabase) {
    const events = demoEvents()
    return { total: events.reduce((s, e) => s + e.amount, 0), events }
  }
  const user = (await supabase.auth.getUser()).data.user
  if (!user) return null
  const [sum, list] = await Promise.all([
    supabase.rpc('my_coins'),
    supabase.from('coin_events').select('id, amount, reason, created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(30),
  ])
  if (sum.error || list.error) return null
  return { total: Number(sum.data ?? 0), events: ((list.data ?? []) as { id: number; amount: number; reason: CoinEvent['reason']; created_at: string }[]).map((e) => ({ ...e, id: String(e.id) })) }
}

/** Neue Coins aus Mails, die seit dem letzten Mal dazugekommen sind (Scan-Coins zeigt die App sofort selbst). */
export function freshEmailCoins(events: CoinEvent[], lastSeen: string | null): CoinEvent[] {
  if (!lastSeen) return []
  return events.filter((e) => e.reason === 'email' && e.created_at > lastSeen)
}

export function getLastSeen(): string | null {
  try {
    return localStorage.getItem(SEEN)
  } catch {
    return null
  }
}
export function setLastSeen(iso: string) {
  try {
    localStorage.setItem(SEEN, iso)
  } catch {
    // egal
  }
}

/** Kontostand für die Startseite: lädt beim Start und nach `refresh()`. */
export function useCoins(enabled: boolean) {
  const [coins, setCoins] = useState<Coins | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let live = true
    void loadCoins()
      .catch(() => null)
      .then((c) => {
        if (!live) return
        setCoins(c)
        // Erster Start mit Coins: nichts feiern, nur den Stand merken
        if (c && !getLastSeen()) setLastSeen(c.events[0]?.created_at ?? new Date().toISOString())
      })
    return () => {
      live = false
    }
  }, [enabled, tick])
  return { coins, refresh: () => setTick((t) => t + 1) }
}
