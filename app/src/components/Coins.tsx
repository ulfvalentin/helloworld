import { useEffect, useRef } from 'react'
import { COIN_DAILY_LIMIT, COIN_RULES, type CoinEvent, type Coins, coinLabel } from '../lib/coins'
import { CoinIcon } from './CoinIcon'
import { XIcon } from './icons'

const fmt = (iso: string) => iso.slice(0, 10).replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3.$2.$1')
const plural = (n: number) => (n === 1 ? 'Coin' : 'Coins')

/** Münze mit Kontostand oben neben dem Konto-Symbol; blinkt, wenn neue Coins dazugekommen sind. Ein Tipp öffnet die Erklärung. */
export function CoinButton({ total, blink, onClick }: { total: number; blink: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`coin-button${blink ? ' blink' : ''}`} onClick={onClick} aria-label={`${total} ${plural(total)}${blink ? ', neu dazugekommen' : ''}. Details öffnen`}>
      <CoinIcon size={40} value={total} />
    </button>
  )
}

/** Fenster „Deine Coins“: Stand, so sammelst du Coins, letzte Gutschriften. */
export function CoinsDialog({ coins, onClose }: { coins: Coins; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    close.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="card stack dialog coins-dialog" role="dialog" aria-modal="true" aria-labelledby="coins-title" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 id="coins-title">Deine Coins</h2>
          <button ref={close} type="button" className="icon-button" aria-label="Schließen" onClick={onClose} style={{ flex: 'none' }}>
            <XIcon size={22} />
          </button>
        </div>
        <div className="coin-balance">
          <CoinIcon size={56} />
          <span>
            <strong>{coins.total}</strong>
            <small>Wheat Shield {plural(coins.total)}</small>
          </span>
        </div>
        <h3>So sammelst du Coins</h3>
        <ul className="coin-rules">
          <li>
            <strong>+{COIN_RULES.scan}</strong>
            <span>für jedes neue Produkt, das du prüfst und speicherst (bis zu {COIN_DAILY_LIMIT} pro Tag)</span>
          </li>
          <li>
            <strong>+{COIN_RULES.email}</strong>
            <span>für jede Hersteller-Mail, die ein Admin übernommen hat</span>
          </li>
        </ul>
        {coins.events.length > 0 && (
          <>
            <h3>Zuletzt</h3>
            <ul className="coin-history">
              {coins.events.slice(0, 8).map((e) => (
                <li key={e.id}>
                  <span>
                    {coinLabel(e)}
                    <small>{fmt(e.created_at)}</small>
                  </span>
                  <strong>+{e.amount}</strong>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="small">Coins sind ein Dankeschön, kein Zahlungsmittel.</p>
        <button type="button" className="primary" onClick={onClose}>
          Schließen
        </button>
      </div>
    </div>
  )
}

/** Auf der Startseite: neue Coins, die seit dem letzten Besuch aus übernommenen Mails dazugekommen sind. */
export function CoinCelebration({ events, onClose }: { events: CoinEvent[]; onClose: () => void }) {
  const sum = events.reduce((s, e) => s + e.amount, 0)
  return (
    <div className="card coin-celebration" role="status">
      <CoinIcon size={44} className="coin-spin" />
      <span>
        <strong>Mail übernommen</strong>
        <small>
          {events.length === 1 ? 'Danke!' : `${events.length} Mails – danke!`} +{sum} {plural(sum)} für dich
        </small>
      </span>
      <button type="button" className="icon-button" aria-label="Schließen" onClick={onClose}>
        <XIcon size={20} />
      </button>
    </div>
  )
}

/** Kurze Einblendung oben nach dem Speichern: „+1 Coin“. */
export function CoinToast({ amount, text, onDone }: { amount: number; text?: string; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 3200)
    return () => clearTimeout(t)
  }, [onDone])
  return (
    <div className={`coin-toast${amount > 0 ? '' : ' neutral'}`} role="status" aria-live="polite">
      {amount > 0 && <CoinIcon size={30} className="coin-spin" />}
      <strong>{text ?? `+${amount} ${plural(amount)}`}</strong>
    </div>
  )
}
