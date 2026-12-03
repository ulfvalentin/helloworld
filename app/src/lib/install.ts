import { useSyncExternalStore } from 'react'

/** Chrome/Android: Ereignis, mit dem sich die echte Installations-Abfrage öffnen lässt. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

/** Läuft die App schon vom Homescreen (ohne Browser-Leiste)? */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

/** iPhone/iPad: dort gibt es keine Installations-Abfrage, nur „Teilen → Zum Home-Bildschirm“. */
export function isIos(): boolean {
  const ua = navigator.userAgent
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)
}

if (typeof window !== 'undefined') {
  // Früh mithören: Das Ereignis kommt oft, bevor die Startseite angezeigt wird
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    deferred = null
    notify()
  })
}

export type InstallState = 'installed' | 'prompt' | 'ios' | 'manual'

function current(): InstallState {
  if (installed || isStandalone()) return 'installed'
  if (deferred) return 'prompt'
  if (isIos()) return 'ios'
  return 'manual'
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    current,
  )
}

/** Öffnet die Installations-Abfrage (nur Chrome/Android). */
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false
  const e = deferred
  deferred = null
  await e.prompt()
  const choice = await e.userChoice.catch(() => ({ outcome: 'dismissed' as const }))
  notify()
  return choice.outcome === 'accepted'
}
