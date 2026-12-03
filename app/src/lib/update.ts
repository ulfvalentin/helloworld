import { useEffect, useState } from 'react'


export interface ReleaseNote {
  date: string
  items: string[]
}

/** Läuft eine neuere Version auf dem Server? Prüft /version.json beim Start, beim Zurückkehren zur App und alle 10 Minuten. */
export function useAppUpdate(): { available: boolean; notes: ReleaseNote[] } {
  const [state, setState] = useState<{ available: boolean; notes: ReleaseNote[] }>({ available: false, notes: [] })
  useEffect(() => {
    if (import.meta.env.DEV) return
    let live = true
    const check = async () => {
      const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' }).catch(() => null)
      const v = (await res?.json().catch(() => null)) as { id?: string; notes?: ReleaseNote[] } | null
      if (live && v?.id && v.id !== __BUILD_ID__) setState({ available: true, notes: v.notes ?? [] })
    }
    void check()
    const t = setInterval(check, 10 * 60 * 1000)
    const onVisible = () => document.visibilityState === 'visible' && void check()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      live = false
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return state
}

/** Neue Version laden (Seite neu, am Zwischenspeicher vorbei). */
export function applyUpdate() {
  const url = new URL(window.location.href)
  url.searchParams.set('v', String(Date.now()))
  window.location.replace(url.toString())
}
