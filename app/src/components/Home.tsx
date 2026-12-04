import { useEffect, useState } from 'react'
import { STATUS_META } from '../lib/classify'
import { repository } from '../lib/repository'
import type { Product } from '../types'
import { DatabaseIcon, MailIcon, ScanLineIcon } from './icons'
import { displayBrand, displayName, Thumb } from './ProductList'
import { StatusIcon } from './statusIcons'
import { InstallButton } from './InstallButton'
import { CoinCelebration, CoinPill, CoinsDialog } from './Coins'
import type { CoinEvent, Coins } from '../lib/coins'

export type HomeTarget = 'scan' | 'list' | 'email'

const TILES: { target: HomeTarget; title: string; text: string; Icon: typeof ScanLineIcon }[] = [
  { target: 'scan', title: 'Lebensmittel prüfen', text: 'Barcode scannen, Zutaten fotografieren', Icon: ScanLineIcon },
  { target: 'list', title: 'In Datenbank suchen', text: 'Schon geprüfte Produkte finden', Icon: DatabaseIcon },
  { target: 'email', title: 'Via E-Mail verifizieren', text: 'Bestätigung vom Hersteller hinzufügen', Icon: MailIcon },
]

/** Startbildschirm: drei große Kacheln für die drei Aufgaben der App. */
export function Home({
  coins = null,
  celebrate = [],
  onCelebrated,
  onOpen,
  onOpenProduct,
  newMails = 0,
  reviewProducts = 0,
  reviewNotes = 0,
  readyChecks = 0,
}: {
  /** Kontostand (`null`: Coins nicht eingerichtet) */
  coins?: Coins | null
  /** neue Mail-Coins seit dem letzten Besuch */
  celebrate?: CoinEvent[]
  onCelebrated?: () => void
  onOpen: (t: HomeTarget) => void
  onOpenProduct?: (p: Product) => void
  newMails?: number
  /** nur Admins: neue Produkte und offene Anmerkungen zur Kontrolle */
  reviewProducts?: number
  reviewNotes?: number
  readyChecks?: number
}) {
  const [recent, setRecent] = useState<Product[]>([])
  const [coinsOpen, setCoinsOpen] = useState(false)
  useEffect(() => {
    repository
      .listProducts()
      .then((l) => setRecent(l.slice(0, 3)))
      .catch(() => setRecent([]))
  }, [])
  return (
    <div className="page stack" data-page="home">
      <h1>Was möchtest du tun?</h1>
      {coins && (
        <div className="coin-row">
          <CoinPill total={coins.total} onClick={() => setCoinsOpen(true)} />
        </div>
      )}
      {celebrate.length > 0 && onCelebrated && <CoinCelebration events={celebrate} onClose={onCelebrated} />}
      {coinsOpen && coins && <CoinsDialog coins={coins} onClose={() => setCoinsOpen(false)} />}
      {TILES.map(({ target, title, text, Icon }) => {
        const badge =
          target === 'email' && newMails > 0
            ? `${newMails} neue ${newMails === 1 ? 'Mail' : 'Mails'} im Posteingang`
            : target === 'list' && reviewProducts + reviewNotes > 0
              ? [
                  reviewProducts ? `${reviewProducts} ${reviewProducts === 1 ? 'neues Produkt' : 'neue Produkte'}` : '',
                  reviewNotes ? `${reviewNotes} ${reviewNotes === 1 ? 'Anmerkung' : 'Anmerkungen'}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ') + ' zur Kontrolle'
            : target === 'scan' && readyChecks > 0
              ? `${readyChecks === 1 ? '1 Ergebnis' : `${readyChecks} Ergebnisse`} – noch nicht gespeichert`
              : null
        const gold = target === 'scan' || target === 'list'
        return (
          <button key={target} type="button" className={`home-tile${target === 'scan' ? ' main' : ''}`} onClick={() => onOpen(target)}>
            <Icon size={36} />
            <span>
              <strong>{title}</strong>
              <small>{text}</small>
              {badge && (
                <em className={`tile-badge${gold ? ' gold' : ''}`}>
                  <span className="new-dot" /> {badge}
                </em>
              )}
            </span>
          </button>
        )
      })}
      {recent.length > 0 && onOpenProduct && (
        <section className="stack recent" aria-label="Zuletzt geprüft">
          <h2 className="recent-title">Zuletzt geprüft</h2>
          <ul className="product-list">
            {recent.map((p) => (
              <li key={p.id}>
                <button type="button" className={`product-row st-${p.status}`} onClick={() => onOpenProduct(p)}>
                  <Thumb url={p.image_url} letter={displayName(p.name).charAt(0)} />
                  <span className="product-row-text">
                    <strong>{displayName(p.name)}</strong>
                    {p.brand && <span className="product-row-brand">{displayBrand(p.brand)}</span>}
                    <span className="product-row-status">
                      <StatusIcon status={p.status} size={22} /> {STATUS_META[p.status].short}
                    </span>
                  </span>
                  <span className="product-row-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="text-button" onClick={() => onOpen('list')}>
            Alle anzeigen ›
          </button>
        </section>
      )}
      {celebrate.length === 0 && <InstallButton />}
    </div>
  )
}
