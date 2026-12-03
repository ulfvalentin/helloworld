import { track } from '../lib/track'
import { useState } from 'react'
import { promptInstall, useInstallState } from '../lib/install'
import { XIcon } from './icons'

const HIDE_KEY = 'ws-install-hidden'

/**
 * Knopf „Zum Home-Bildschirm hinzufügen“ auf der Startseite. Unsichtbar, wenn die App schon vom Homescreen läuft.
 * Android/Chrome: echte Installations-Abfrage. iPhone: kurze Anleitung (Apple erlaubt Webseiten keine Abfrage).
 */
export function InstallButton() {
  const state = useInstallState()
  const [help, setHelp] = useState(false)
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === '1'
    } catch {
      return false
    }
  })
  if (state === 'installed' || hidden) return null

  const hide = () => {
    setHidden(true)
    try {
      localStorage.setItem(HIDE_KEY, '1')
    } catch {
      // egal
    }
  }

  return (
    <div className="card stack install-card">
      <div className="install-head">
        <img src="/brand/png/app-icon-180.png" alt="" width={48} height={48} />
        <span>
          <strong>Als App auf dem Handy</strong>
          <small>Mit einem Symbol auf dem Home-Bildschirm öffnest du Wheat Shield wie jede andere App.</small>
        </span>
        <button type="button" className="icon-button" aria-label="Nicht mehr anzeigen" onClick={hide}>
          <XIcon size={20} />
        </button>
      </div>
      {help ? (
        state === 'ios' ? (
          <ol className="howto">
            <li>
              Auf das <strong>Teilen-Symbol</strong> tippen (Viereck mit Pfeil nach oben) – in Safari unten, in Vivaldi, Chrome
              oder Firefox oft oben in der Adresszeile oder im Menü.
            </li>
            <li>
              <strong>„Zum Home-Bildschirm“</strong> wählen (eventuell etwas nach unten wischen).
            </li>
            <li>
              Auf <strong>„Hinzufügen“</strong> tippen.
            </li>
          </ol>
        ) : (
          <ol className="howto">
            <li>
              Im Browser oben rechts das <strong>Menü (⋮)</strong> öffnen.
            </li>
            <li>
              <strong>„Zum Startbildschirm hinzufügen“</strong> bzw. <strong>„App installieren“</strong> wählen.
            </li>
          </ol>
        )
      ) : (
        <button
          type="button"
          className="primary"
          onClick={() => {
            track('install_clicked', { kind: state })
            if (state === 'prompt') void promptInstall()
            else setHelp(true)
          }}
          aria-label="Zum Home-Bildschirm hinzufügen"
        >
          App-Symbol hinzufügen
        </button>
      )}
    </div>
  )
}
