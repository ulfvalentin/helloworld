import { useEffect, useRef, useState } from 'react'
import { UserIcon } from './icons'

/** Personen-Icon oben rechts; öffnet ein kleines Menü mit E-Mail-Adresse und „Abmelden“. */
export function AccountMenu({
  email,
  onFeedback,
  onSignOut,
  onIntro,
  onStats,
  onViewAs,
  viewingAsUser = false,
  updateAvailable = false,
  onUpdate,
}: {
  email: string | null
  onFeedback: () => void
  onSignOut: () => void
  onIntro?: () => void
  /** nur Admins: Nutzungsstatistik */
  onStats?: () => void
  /** nur echte Admins: zwischen Admin- und Nutzer-Ansicht wechseln */
  onViewAs?: () => void
  viewingAsUser?: boolean
  /** neue Version auf dem Server: roter Punkt am Symbol und Menüpunkt „App-Update“ */
  updateAvailable?: boolean
  onUpdate?: () => void
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="account" ref={root}>
      <button
        type="button"
        className="icon-button"
        aria-label="Konto"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <UserIcon size={24} />
        {updateAvailable && <span className="update-badge" aria-label="App-Update verfügbar" />}
      </button>
      {open && (
        <div className="menu" role="menu">
          {updateAvailable && onUpdate && (
            <button
              type="button"
              role="menuitem"
              className="menu-update"
              onClick={() => {
                setOpen(false)
                onUpdate()
              }}
            >
              <span className="update-dot" aria-hidden="true" /> App-Update
            </button>
          )}
          {email && <p className="menu-email">{email}</p>}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onFeedback()
            }}
          >
            Feedback senden
          </button>
          {onViewAs && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onViewAs()
              }}
            >
              {viewingAsUser ? 'Zurück zur Admin-Ansicht' : 'Als normaler Nutzer ansehen'}
            </button>
          )}
          {onStats && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onStats()
              }}
            >
              Nutzungsstatistik
            </button>
          )}
          {onIntro && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onIntro()
              }}
            >
              Einführung ansehen
            </button>
          )}
          <button type="button" role="menuitem" onClick={onSignOut}>
            Abmelden
          </button>
          <p className="menu-version">Version {__BUILD_ID__.slice(0, 7)}</p>
        </div>
      )}
    </div>
  )
}
