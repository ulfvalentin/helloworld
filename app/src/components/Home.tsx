import { DatabaseIcon, MailIcon, ScanLineIcon } from './icons'

export type HomeTarget = 'scan' | 'list' | 'email'

const TILES: { target: HomeTarget; title: string; text: string; Icon: typeof ScanLineIcon }[] = [
  { target: 'scan', title: 'Lebensmittel prüfen', text: 'Barcode scannen, Zutaten fotografieren', Icon: ScanLineIcon },
  { target: 'list', title: 'In Datenbank suchen', text: 'Schon geprüfte Produkte finden', Icon: DatabaseIcon },
  { target: 'email', title: 'Via E-Mail verifizieren', text: 'Bestätigung vom Hersteller hinzufügen', Icon: MailIcon },
]

/** Startbildschirm: drei große Kacheln für die drei Aufgaben der App. */
export function Home({ onOpen }: { onOpen: (t: HomeTarget) => void }) {
  return (
    <div className="page stack" data-page="home">
      <h1>Was möchtest du tun?</h1>
      {TILES.map(({ target, title, text, Icon }) => (
        <button key={target} type="button" className="home-tile" onClick={() => onOpen(target)}>
          <Icon size={36} />
          <span>
            <strong>{title}</strong>
            <small>{text}</small>
          </span>
        </button>
      ))}
    </div>
  )
}
