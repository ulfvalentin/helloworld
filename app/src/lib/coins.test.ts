import { describe, expect, it } from 'vitest'
import { COIN_RULES, type CoinEvent, coinLabel, freshEmailCoins } from './coins'
import { mailStatusInfo } from '../features/email-import/inbox'

const ev = (id: string, reason: CoinEvent['reason'], at: string): CoinEvent => ({ id, amount: COIN_RULES[reason], reason, created_at: at })

describe('Coins', () => {
  it('Regeln: 1 pro Produkt, 10 pro übernommener Mail', () => {
    expect(COIN_RULES).toEqual({ scan: 1, email: 10 })
  })
  it('Beschriftung je Anlass', () => {
    expect(coinLabel({ reason: 'scan' })).toBe('Neues Produkt geprüft')
    expect(coinLabel({ reason: 'email' })).toBe('Hersteller-Mail übernommen')
  })
  it('feiert nur neue Mail-Coins nach dem letzten Besuch', () => {
    const events = [ev('3', 'email', '2026-12-05T10:00:00Z'), ev('2', 'scan', '2026-12-05T09:00:00Z'), ev('1', 'email', '2026-12-01T10:00:00Z')]
    expect(freshEmailCoins(events, '2026-12-03T00:00:00Z').map((e) => e.id)).toEqual(['3'])
    expect(freshEmailCoins(events, null)).toEqual([])
    expect(freshEmailCoins(events, '2026-12-06T00:00:00Z')).toEqual([])
  })
})

describe('Stand weitergeleiteter Mails', () => {
  it('erklärt jeden Status in Alltagssprache', () => {
    expect(mailStatusInfo('neu')).toMatchObject({ label: 'In Prüfung', tone: 'pending' })
    expect(mailStatusInfo('erledigt')).toMatchObject({ label: 'Übernommen', tone: 'ok' })
    expect(mailStatusInfo('verworfen')).toMatchObject({ label: 'Nicht übernommen', tone: 'off' })
    expect(mailStatusInfo('erledigt').hint).toMatch(/10 Coins/)
  })
})
