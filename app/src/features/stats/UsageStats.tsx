import { useEffect, useMemo, useState } from 'react'
import { StatusIcon } from '../../components/statusIcons'
import { STATUS_FILTER_LABEL } from '../../lib/classify'
import { supabase } from '../../lib/supabase'
import type { GlutenStatus } from '../../types'

interface Ev {
  user_id: string | null
  event: string
  props: Record<string, unknown>
  created_at: string
}

const DAY = 864e5
const RANGES = [7, 30, 90] as const
const STATUSES: GlutenStatus[] = ['verified_gluten_free', 'unverified_gluten_free', 'may_contain_gluten', 'contains_gluten', 'unknown']

/** Ereignisse seit `since` (seitenweise, höchstens 20 000). `null`: Tabelle fehlt oder kein Zugriff. */
async function loadEvents(since: Date): Promise<Ev[] | null> {
  if (!supabase) return []
  const all: Ev[] = []
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase
      .from('usage_events')
      .select('user_id, event, props, created_at')
      .gte('created_at', since.toISOString())
      .order('created_at', { ascending: false })
      .range(from, from + 999)
    if (error) return null
    all.push(...((data ?? []) as Ev[]))
    if (!data || data.length < 1000) break
  }
  return all
}

const dayKey = (iso: string) => iso.slice(0, 10)
const de = (d: string) => d.replace(/^(\d{4})-(\d{2})-(\d{2}).*$/, '$3.$2.')

/** Nutzungsstatistik (nur Admins): wer nutzt die App wie oft und wofür. */
export function UsageStats() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(30)
  const [events, setEvents] = useState<Ev[] | null | undefined>(undefined)
  const [users, setUsers] = useState<Record<string, string>>({})

  useEffect(() => {
    let live = true
    setEvents(undefined)
    void loadEvents(new Date(Date.now() - days * DAY)).then((e) => live && setEvents(e))
    return () => {
      live = false
    }
  }, [days])
  useEffect(() => {
    void supabase?.rpc('usage_users').then(({ data }) => {
      const map: Record<string, string> = {}
      for (const u of (data ?? []) as { id: string; email: string }[]) map[u.id] = u.email
      setUsers(map)
    })
  }, [])

  const s = useMemo(() => {
    const ev = events ?? []
    const count = (name: string) => ev.filter((e) => e.event === name).length
    const active = new Set(ev.map((e) => e.user_id).filter(Boolean))
    const dayList = Array.from({ length: days }, (_, i) => dayKey(new Date(Date.now() - (days - 1 - i) * DAY).toISOString()))
    const perDay = dayList.map((d) => {
      const today = ev.filter((e) => dayKey(e.created_at) === d)
      return { d, users: new Set(today.map((e) => e.user_id)).size, checks: today.filter((e) => e.event === 'check_started').length }
    })
    const saved = ev.filter((e) => e.event === 'check_saved')
    const byStatus = STATUSES.map((st) => ({ st, n: saved.filter((e) => e.props.status === st).length }))
    const started = ev.filter((e) => e.event === 'check_started')
    const perUser = [...active].map((id) => {
      const mine = ev.filter((e) => e.user_id === id)
      return {
        id: id as string,
        last: mine[0]?.created_at ?? '',
        opens: mine.filter((e) => e.event === 'app_open').length,
        checks: mine.filter((e) => e.event === 'check_started').length,
        saved: mine.filter((e) => e.event === 'check_saved').length,
      }
    })
    perUser.sort((a, b) => b.last.localeCompare(a.last))
    return {
      active: active.size,
      opens: count('app_open'),
      standalone: ev.filter((e) => e.event === 'app_open' && e.props.standalone === true).length,
      started: started.length,
      withBarcode: started.filter((e) => e.props.barcode === true).length,
      saved: saved.length,
      discarded: count('check_discarded'),
      dbHits: count('barcode_found_in_db'),
      searches: count('db_search'),
      views: count('product_viewed'),
      inquiries: count('manufacturer_inquiry'),
      confirmations: count('confirmation_saved'),
      installs: count('install_clicked'),
      perDay,
      byStatus,
      perUser,
    }
  }, [events, days])

  const maxDay = Math.max(1, ...s.perDay.map((p) => Math.max(p.users, p.checks)))
  const maxStatus = Math.max(1, ...s.byStatus.map((b) => b.n))
  const pct = (a: number, b: number) => `${Math.round((100 * a) / b)} %`

  return (
    <div className="page stack" data-page="stats">
      <h1>Nutzung</h1>
      <div className="filter-chips" role="group" aria-label="Zeitraum">
        {RANGES.map((r) => (
          <button key={r} type="button" className={days === r ? 'active' : ''} aria-pressed={days === r} onClick={() => setDays(r)}>
            Letzte {r} Tage
          </button>
        ))}
      </div>

      {events === undefined ? (
        <p>Lade …</p>
      ) : events === null ? (
        <p className="notice-box warn">
          Statistik nicht verfügbar. Bitte in Supabase die Migration <code>20261207000000_usage_events.sql</code> ausführen (und{' '}
          <code>20261206000000_admins_rules.sql</code>, falls noch nicht geschehen).
        </p>
      ) : (
        <>
          <div className="kpi-grid">
            <Kpi label="Aktive Nutzer" value={s.active} />
            <Kpi label="App geöffnet" value={s.opens} hint={s.opens ? `${pct(s.standalone, s.opens)} vom Home-Bildschirm` : undefined} />
            <Kpi label="Prüfungen gestartet" value={s.started} hint={s.started ? `${pct(s.withBarcode, s.started)} mit Barcode` : undefined} />
            <Kpi label="Prüfungen gespeichert" value={s.saved} hint={s.discarded ? `${s.discarded} verworfen` : undefined} />
            <Kpi label="Barcode schon bekannt" value={s.dbHits} />
            <Kpi label="Datenbank-Suchen" value={s.searches} />
            <Kpi label="Produkte angesehen" value={s.views} />
            <Kpi label="Hersteller angefragt" value={s.inquiries} />
            <Kpi label="Bestätigungen gespeichert" value={s.confirmations} />
            <Kpi label="„App-Symbol hinzufügen“" value={s.installs} />
          </div>

          <section className="card stack">
            <h3>Pro Tag</h3>
            <p className="small">
              <span className="legend users" /> aktive Nutzer · <span className="legend checks" /> Prüfungen
            </p>
            <div className="day-chart" role="img" aria-label="Aktive Nutzer und Prüfungen pro Tag">
              {s.perDay.map((p) => (
                <div key={p.d} className="day-col" title={`${de(p.d)}: ${p.users} Nutzer, ${p.checks} Prüfungen`}>
                  <span className="bar users" style={{ height: `${(100 * p.users) / maxDay}%` }} />
                  <span className="bar checks" style={{ height: `${(100 * p.checks) / maxDay}%` }} />
                </div>
              ))}
            </div>
            <div className="day-axis small">
              <span>{de(s.perDay[0]?.d ?? '')}</span>
              <span>heute</span>
            </div>
          </section>

          <section className="card stack">
            <h3>Ergebnisse der gespeicherten Prüfungen</h3>
            {s.byStatus.map(({ st, n }) => (
              <div key={st} className={`status-bar st-${st}`}>
                <StatusIcon status={st} size={22} />
                <span className="status-bar-label">{STATUS_FILTER_LABEL[st]}</span>
                <span className="status-bar-track">
                  <span style={{ width: `${(100 * n) / maxStatus}%` }} />
                </span>
                <strong>{n}</strong>
              </div>
            ))}
          </section>

          <section className="card stack">
            <h3>Nach Nutzer</h3>
            {s.perUser.length === 0 ? (
              <p>Noch keine Nutzung im Zeitraum.</p>
            ) : (
              <table className="usage-table">
                <thead>
                  <tr>
                    <th>Nutzer</th>
                    <th>Zuletzt</th>
                    <th>Starts</th>
                    <th>Prüfungen</th>
                  </tr>
                </thead>
                <tbody>
                  {s.perUser.map((u) => (
                    <tr key={u.id}>
                      <td>{users[u.id]?.split('@')[0] ?? 'Nutzer'}</td>
                      <td>{de(u.last)}</td>
                      <td>{u.opens}</td>
                      <td>
                        {u.checks}
                        {u.saved ? ` (${u.saved} gesp.)` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <p className="small">Gezählt wird nur in der angemeldeten App, ohne Cookies oder fremde Dienste. Die Daten liegen in der eigenen Datenbank.</p>
        </>
      )}
    </div>
  )
}

function Kpi({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="kpi">
      <strong>{value}</strong>
      <span>{label}</span>
      {hint && <small>{hint}</small>}
    </div>
  )
}
