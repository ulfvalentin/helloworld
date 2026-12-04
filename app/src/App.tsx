import { track } from './lib/track'
import { isStandalone } from './lib/install'
import { useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AccountMenu } from './components/AccountMenu'
import { Login } from './components/Login'
import { LogoHorizontal, LogoStacked } from './components/Logo'
import { ProductDetail } from './components/ProductDetail'
import { Home } from './components/Home'
import { CoinButton, CoinsDialog, CoinToast } from './components/Coins'
import { COIN_DAILY_LIMIT, freshEmailCoins, getLastSeen, setLastSeen, useCoins } from './lib/coins'
import { UsageStats } from './features/stats/UsageStats'
import { UpdateDialog } from './components/UpdateDialog'
import { useAppUpdate } from './lib/update'
import { Onboarding, onboardingSeen } from './components/Onboarding'
import { DatabaseIcon, HouseIcon, MailIcon, ScanLineIcon } from './components/icons'
import { ProductList } from './components/ProductList'
import { CheckWizard } from './features/check-wizard/CheckWizard'
import { EmailImport } from './features/email-import'
import { countNewInbox } from './features/email-import/inbox'
import { checkAdmin, loadRules } from './lib/rules'
import { countReview } from './lib/review'
import { FeedbackPage } from './features/feedback'
import { ScanPage } from './features/scan-page'
import { repository } from './lib/repository'
import { supabase } from './lib/supabase'
import { draftFromProduct } from './lib/runCheck'
import { IS_TEST } from './lib/appEnv'
import { loadCheckModules, useScanFlow } from './lib/useScanFlow'
import type { Draft, Product } from './types'

type View =
  | { kind: 'home' }
  | { kind: 'scan' }
  | { kind: 'draft'; draft: Draft; id: number; job?: number }
  | { kind: 'list' }
  | { kind: 'email' }
  | { kind: 'stats' }
  | { kind: 'feedback'; from: string }
  | { kind: 'product'; product: Product; notice?: string | null; from?: 'scan' }

export default function App() {
  const [view, setView] = useState<View>({ kind: 'home' })
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null)
  // `id` setzt die Scan-Seite bei einer neuen Prüfung zurück (z. B. nach weiteren Fotos)
  const draftId = useRef(0)
  // Ergebnis nur anzeigen, wenn man noch beim Prüfen ist; sonst wartet es am Reiter „Prüfen“ (kein ungefragter Sprung)
  const viewRef = useRef(view)
  viewRef.current = view
  const scan = useScanFlow((draft, job) => {
    const k = viewRef.current.kind
    if (k !== 'scan' && k !== 'draft') return false
    setView({ kind: 'draft', draft, id: ++draftId.current, job })
    return true
  })
  /** fertige Prüfungen, die noch niemand angesehen hat (Punkt am Reiter „Prüfen“) */
  const readyCount = scan.jobs.filter((j) => j.draft && !j.seen).length
  // Ungespeicherte Ergebnisse oder laufende Suchen: vor dem Schließen/Neuladen warnen
  const unsaved = scan.jobs.length > 0
  useEffect(() => {
    if (!unsaved) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  function openJob(id: number) {
    const job = scan.jobs.find((j) => j.id === id)
    if (!job?.draft) return
    scan.markSeen(id)
    setView({ kind: 'draft', draft: job.draft, id: ++draftId.current, job: id })
  }
  const [wizardKey, setWizardKey] = useState(0)
  /** Zuletzt mit „Speichern – nächstes Produkt“ gespeichert: Schritt 1 bestätigt es sichtbar */
  const [lastSaved, setLastSaved] = useState<Product | null>(null)
  const [confirmRestart, setConfirmRestart] = useState(false)
  // Wheat Shield Coins: Kontostand, Einblendung nach dem Speichern, Hinweis auf neue Mail-Coins
  const { coins, refresh: refreshCoins } = useCoins(session !== undefined && !(supabase && session === null))
  const [coinToast, setCoinToast] = useState<{ amount: number; text?: string } | null>(null)
  /** Kontostand vor dem Speichern: Erst wenn er nach dem Neuladen wirklich gestiegen ist, wird „+n Coins“ gezeigt */
  const pendingEarn = useRef<number | null>(null)
  const [, setCelebrated] = useState(0) // erzwingt neues Zeichnen nach „Gesehen“
  const [coinsOpen, setCoinsOpen] = useState(false)
  /** Münze blinkt, bis sie angetippt wird, sobald der Kontostand gestiegen ist (nicht beim ersten Laden) */
  const [coinBlink, setCoinBlink] = useState(false)
  const lastTotal = useRef<number | null>(null)
  useEffect(() => {
    if (!coins) return
    if (lastTotal.current !== null && coins.total > lastTotal.current) setCoinBlink(true)
    lastTotal.current = coins.total
  }, [coins])
  const celebrate = coins ? freshEmailCoins(coins.events, getLastSeen()) : []
  const earnCoins = (amount = 0) => {
    if (amount <= 0 || !coins) return
    pendingEarn.current = coins.total
    // Die Datenbank vergibt den Coin beim Speichern – kurz danach den Stand neu laden
    setTimeout(refreshCoins, 600)
  }
  useEffect(() => {
    if (!coins || pendingEarn.current === null) return
    const gained = coins.total - pendingEarn.current
    pendingEarn.current = null
    setCoinToast(gained > 0 ? { amount: gained } : { amount: 0, text: `Heute schon ${COIN_DAILY_LIMIT} Produkte – morgen gibt es wieder Coins` })
  }, [coins])
  const update = useAppUpdate()
  const [showUpdate, setShowUpdate] = useState(false)
  /** Einführung beim ersten Öffnen (nach der Anmeldung) */
  const [intro, setIntro] = useState(() => !onboardingSeen())
  /** neue, ungeöffnete Mails im Posteingang (grüner Punkt auf Start-Kachel und Reiter) */
  const [newMails, setNewMails] = useState(0)
  const [realAdmin, setRealAdmin] = useState(false)
  /** Admins können die App so ansehen, wie ein normaler Nutzer sie sieht (nur die Anzeige; die Rechte bleiben bei der Datenbank) */
  const [viewAsUser, setViewAsUser] = useState(() => {
    try {
      return sessionStorage.getItem('ws-view-as-user') === '1'
    } catch {
      return false
    }
  })
  const isAdmin = realAdmin && !viewAsUser
  const toggleViewAsUser = () => {
    const next = !viewAsUser
    setViewAsUser(next)
    try {
      sessionStorage.setItem('ws-view-as-user', next ? '1' : '0')
    } catch {
      // egal
    }
    setView({ kind: 'home' })
  }
  // Prüf-Module gleich beim Start laden (sonst fehlen sie nach einem Update beim ersten Prüfen)
  useEffect(() => {
    void loadCheckModules().catch(() => undefined)
  }, [])
  const [review, setReview] = useState({ products: 0, notes: 0 })
  const refreshMails = () => {
    void countNewInbox().then(setNewMails)
    void countReview().then(setReview)
  }
  // Admin-Rechte und Hersteller-Regeln nach der Anmeldung laden
  useEffect(() => {
    if (supabase && !session) return setRealAdmin(false)
    void checkAdmin().then(setRealAdmin)
    track('app_open', { standalone: isStandalone() })
    void loadRules()
  }, [session])

  function openScan() {
    // Erneuter Tipp auf „Prüfen“ während einer Prüfung: neu anfangen, aber nur nach Rückfrage
    if (view.kind === 'scan' && (scan.files.length > 0 || scan.barcode)) {
      setConfirmRestart(true)
      return
    }
    // Nichts zu verlieren: einfach wieder bei Schritt 1 beginnen
    if (view.kind === 'scan') {
      setWizardKey((k) => k + 1)
      return
    }
    setView({ kind: 'scan' })
  }

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const needsLogin = supabase && session === null
  // Beim Start, bei jedem Wechsel zur Startseite und jede Minute nachsehen
  useEffect(() => {
    if (supabase && !session) return
    refreshMails()
    const t = setInterval(refreshMails, 60000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, view.kind === 'home'])
  const tab = view.kind === 'feedback' || view.kind === 'stats' ? null : view.kind === 'home' ? 'home' : view.kind === 'list' || view.kind === 'product' ? 'list' : view.kind === 'email' ? 'email' : 'scan'

  return (
    <div className="app">
      {IS_TEST && (
        <p className="test-banner" role="note">
          Testumgebung – Daten sind nicht echt
        </p>
      )}
      {/* Auf Splash und Login steht das gestapelte Logo – dort kein zweites im Header */}
      {session !== undefined && !needsLogin && (
        <header>
          <LogoHorizontal />
          <div className="header-actions">
          {coins && (
            <CoinButton
              total={coins.total}
              blink={coinBlink}
              onClick={() => {
                setCoinBlink(false)
                setCoinsOpen(true)
              }}
            />
          )}
          {supabase && session && (
            <AccountMenu
              email={session.user.email ?? null}
              onFeedback={() => setView({ kind: 'feedback', from: view.kind })}
              onSignOut={() => supabase!.auth.signOut()}
              onIntro={() => setIntro(true)}
              onStats={isAdmin ? () => setView({ kind: 'stats' }) : undefined}
              onViewAs={realAdmin ? toggleViewAsUser : undefined}
              viewingAsUser={viewAsUser}
              updateAvailable={update.available}
              onUpdate={() => setShowUpdate(true)}
            />
          )}
          </div>
        </header>
      )}
      {repository.mode === 'local' && (
        <p className="notice">
          Demo – Daten nur auf diesem Gerät
        </p>
      )}
      {realAdmin && viewAsUser && (
        <div className="view-as-banner" role="status">
          <span>Du siehst die App als <strong>normaler Nutzer</strong>.</span>
          <button type="button" onClick={toggleViewAsUser}>
            Zurück zur Admin-Ansicht
          </button>
        </div>
      )}
      <main>
        {session === undefined ? (
          <div className="splash">
            <LogoStacked />
          </div>
        ) : needsLogin ? (
          <Login />
        ) : view.kind === 'home' ? (
          <Home celebrate={celebrate} onCelebrated={() => { setLastSeen(new Date().toISOString()); setCelebrated((n) => n + 1) }} onOpenProduct={(product) => setView({ kind: 'product', product })} newMails={isAdmin ? newMails : 0} reviewProducts={isAdmin ? review.products : 0} reviewNotes={isAdmin ? review.notes : 0} readyChecks={readyCount} onOpen={(kind) => (kind === 'scan' ? openScan() : setView({ kind }))} />
        ) : view.kind === 'scan' ? (
          <CheckWizard
            key={wizardKey}
            scan={scan}
            saved={lastSaved}
            onDismissSaved={() => setLastSaved(null)}
            onOpenJob={openJob}
            isAdmin={isAdmin}
            onOpenProduct={(product) => setView({ kind: 'product', product, from: 'scan' })}
          />
        ) : view.kind === 'draft' ? (
          <ScanPage
            isAdmin={isAdmin}
            key={view.id}
            draft={view.draft}
            onAddPhotos={(files, carry) => scan.addPhotos(view.job ?? null, files, carry)}
            photos={scan.jobs.find((j) => j.id === view.job)?.files ?? []}
            steps={scan.steps}
            checkError={scan.error}
            onSaved={(product, earned) => {
              if (view.job) scan.remove(view.job)
              earnCoins(earned)
              setView({ kind: 'product', product })
            }}
            onSavedNext={
              view.draft.context.edit
                ? undefined
                : (product, earned) => {
                    if (view.job) scan.remove(view.job)
                    earnCoins(earned)
                    setLastSaved(product)
                    setView({ kind: 'scan' })
                  }
            }
            onCancel={() => {
              if (view.job) scan.remove(view.job)
              setView(view.draft.context.edit && view.draft.existing ? { kind: 'product', product: view.draft.existing } : { kind: scan.jobs.length > 1 ? 'scan' : 'home' })
            }}
          />
        ) : view.kind === 'feedback' ? (
          <FeedbackPage email={session?.user.email ?? null} page={view.from} onDone={() => setView({ kind: 'home' })} />
        ) : view.kind === 'stats' ? (
          <UsageStats />
        ) : view.kind === 'email' ? (
          <EmailImport isAdmin={isAdmin} onInboxChange={refreshMails} userEmail={session?.user.email ?? null} onSaved={(product, notice) => setView({ kind: 'product', product, notice })} />
        ) : view.kind === 'list' ? (
          <ProductList isAdmin={isAdmin} onOpen={(product) => setView({ kind: 'product', product })} />
        ) : (
          <ProductDetail
            isAdmin={isAdmin}
            onOpenEmail={() => setView({ kind: 'email' })}
            onReviewChange={refreshMails}
            product={view.product}
            notice={view.notice}
            onRescan={() => setView({ kind: 'scan' })}
            onDeleted={() => setView({ kind: 'list' })}
            onChange={(product) => setView({ kind: 'product', product })}
            onBack={() => setView({ kind: view.from === 'scan' ? 'scan' : 'list' })}
            onEdit={() => setView({ kind: 'draft', draft: draftFromProduct(view.product), id: ++draftId.current })}
          />
        )}
      </main>
      {coinsOpen && coins && <CoinsDialog coins={coins} onClose={() => setCoinsOpen(false)} />}
      {coinToast !== null && <CoinToast amount={coinToast.amount} text={coinToast.text} onDone={() => setCoinToast(null)} />}
      {showUpdate && <UpdateDialog notes={update.notes} onClose={() => setShowUpdate(false)} />}
      {intro && session !== undefined && !needsLogin && <Onboarding onDone={() => setIntro(false)} />}
      {confirmRestart && (
        <div className="dialog-backdrop" onClick={() => setConfirmRestart(false)}>
          <div className="card stack dialog" role="alertdialog" aria-modal="true" aria-label="Neue Prüfung" onClick={(e) => e.stopPropagation()}>
            <p className="lead">
              <strong>Neue Prüfung beginnen?</strong>
            </p>
            <p>Die bisherigen Fotos werden verworfen.</p>
            <button type="button" className="primary" onClick={() => setConfirmRestart(false)} autoFocus>
              Weiter prüfen
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmRestart(false)
                scan.reset()
                setWizardKey((k) => k + 1)
              }}
            >
              Ja, neu anfangen
            </button>
          </div>
        </div>
      )}
      {!needsLogin && (
        <nav aria-label="Hauptmenü">
          <button
            className={tab === 'home' ? 'active' : ''}
            aria-current={tab === 'home' ? 'page' : undefined}
            onClick={() => setView({ kind: 'home' })}
          >
            <HouseIcon size={24} /> Start
          </button>
          <button
            className={tab === 'scan' ? 'active' : ''}
            aria-current={tab === 'scan' ? 'page' : undefined}
            onClick={openScan}
          >
            <ScanLineIcon size={24} />
            Prüfen
            {readyCount > 0 && <span className="nav-dot" aria-label="Ergebnis fertig" />}
          </button>
          <button
            className={tab === 'list' ? 'active' : ''}
            aria-current={tab === 'list' ? 'page' : undefined}
            onClick={() => setView({ kind: 'list' })}
          >
            <DatabaseIcon size={24} /> Datenbank
            {isAdmin && review.products + review.notes > 0 && <span className="nav-dot green" aria-label="Neues zur Kontrolle" />}
          </button>
          <button
            className={tab === 'email' ? 'active' : ''}
            aria-current={tab === 'email' ? 'page' : undefined}
            onClick={() => setView({ kind: 'email' })}
          >
            <MailIcon size={24} /> E-Mail
            {isAdmin && newMails > 0 && <span className="nav-dot green" aria-label={`${newMails} neue Mails`} />}
          </button>
        </nav>
      )}
    </div>
  )
}
