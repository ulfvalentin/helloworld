import { track } from '../lib/track'
import { useEffect, useState } from 'react'
import { STATUS_FILTER_LABEL, metaFor } from '../lib/classify'
import { repository } from '../lib/repository'
import type { GlutenStatus, Product } from '../types'
import { StatusIcon } from './statusIcons'
import { StatusInfo } from './StatusInfo'
import { listOpenNotes, type OpenNote } from '../lib/notes'
import { listUnseenChanges, type StatusChange } from '../lib/statusChanges'

const FILTERS: { value: GlutenStatus | ''; label: string }[] = [
  { value: '', label: 'Alle' },
  { value: 'verified_gluten_free', label: STATUS_FILTER_LABEL.verified_gluten_free },
  { value: 'renew_gluten_free', label: STATUS_FILTER_LABEL.renew_gluten_free },
  { value: 'unknown', label: STATUS_FILTER_LABEL.unknown },
  { value: 'contains_gluten', label: STATUS_FILTER_LABEL.contains_gluten },
]

/** Anzeige-Schreibweise: erster Buchstabe groß, kein Punkt am Ende. */
export function displayName(s: string | null): string {
  const t = (s ?? '').trim().replace(/[.\s]+$/, '')
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Unbenannt'
}

/** Marke ruhiger: Rechtsform weg, GROSSBUCHSTABEN in normale Schreibweise. */
export function displayBrand(s: string | null): string | null {
  if (!s) return null
  let t = s.replace(/\s*(GmbH\s*&\s*Co\.?\s*KG|GmbH|AG|KG|SE|e\.\s?K\.)\b\.?/g, '').trim()
  if (t.length > 3 && t === t.toUpperCase()) t = t.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase())
  return t || s
}

export function ProductList({ onOpen, isAdmin = false }: { onOpen: (p: Product) => void; isAdmin?: boolean }) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<GlutenStatus | ''>('')
  const [onlyNew, setOnlyNew] = useState(false)
  const [openNotes, setOpenNotes] = useState<OpenNote[]>([])
  useEffect(() => {
    if (isAdmin) void listOpenNotes().then(setOpenNotes)
  }, [isAdmin])
  const [changes, setChanges] = useState<Map<string, StatusChange>>(new Map())
  useEffect(() => {
    if (isAdmin) void listUnseenChanges().then(setChanges)
  }, [isAdmin])
  const noteIds = new Set(openNotes.map((n) => n.product_id))
  const [products, setProducts] = useState<Product[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sort, setSort] = useState<'recent' | 'name'>(() => {
    try {
      return localStorage.getItem('ws-list-sort') === 'name' ? 'name' : 'recent'
    } catch {
      return 'recent'
    }
  })
  const chooseSort = (v: 'recent' | 'name') => {
    setSort(v)
    try {
      localStorage.setItem('ws-list-sort', v)
    } catch {
      // egal
    }
  }

  useEffect(() => {
    let cancelled = false
    const t = setTimeout(() => {
      repository
        .listProducts(search.trim() || undefined)
        .then((list) => {
          if (cancelled) return
          setProducts(list)
          if (search.trim().length >= 3) track('db_search', { hits: list.length })
        })
        .catch((e) => !cancelled && setError(e.message))
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [search])

  const count = (v: GlutenStatus | '') => (products ?? []).filter((p) => !v || p.status === v).length
  const needsReview = (p: Product) => p.reviewed_at === null || noteIds.has(p.id) || changes.has(p.id)
  const newCount = isAdmin ? (products ?? []).filter(needsReview).length : 0
  const filtered = products?.filter((p) => (!filter || p.status === filter) && (!onlyNew || needsReview(p))) ?? []
  const shown = sort === 'name' ? [...filtered].sort((a, b) => displayName(a.name).localeCompare(displayName(b.name), 'de')) : filtered
  return (
    <div className="page stack" data-page="list">
      <div className="title-row">
        <h1>Datenbank</h1>
        <StatusInfo />
      </div>
      <input
        className="search-input"
        type="search"
        aria-label="Produkt oder Marke suchen"
        placeholder="Produkt oder Marke suchen"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {isAdmin && openNotes.length > 0 && (
        <section className="card stack review-card" aria-label="Offene Anmerkungen">
          <h3>Anmerkungen von Nutzern ({openNotes.length})</h3>
          <ul className="note-list">
            {openNotes.slice(0, 5).map((n) => (
              <li key={n.id}>
                <p>„{n.note.length > 140 ? `${n.note.slice(0, 140)} …` : n.note}“</p>
                <small>
                  {n.author_email?.split('@')[0] ?? 'Nutzer'} · {n.created_at.slice(0, 10).replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3.$2.$1')} · zu {displayName(n.product?.name ?? null)}
                </small>
                <button
                  type="button"
                  onClick={() => {
                    void repository.getById(n.product_id).then((p) => p && onOpen(p))
                  }}
                >
                  Produkt öffnen
                </button>
              </li>
            ))}
          </ul>
          {openNotes.length > 5 && <p className="small">Weitere findest du mit dem Filter „Zur Kontrolle“.</p>}
        </section>
      )}
      <div className="filter-wrap">
      <div className="filter-chips" role="group" aria-label="Nach Bewertung filtern">
        {isAdmin && newCount > 0 && (
          <button type="button" className={`review-chip${onlyNew ? ' active' : ''}`} aria-pressed={onlyNew} onClick={() => setOnlyNew(!onlyNew)}>
            Zur Kontrolle ({newCount})
          </button>
        )}
        {FILTERS.map((f) => (
          <button
            key={f.value || 'alle'}
            ref={filter === f.value ? (el) => el?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }) : undefined}
            type="button" className={`${f.value ? `st-${f.value}` : ''}${filter === f.value ? ' active' : ''}`} aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>
            {f.value && <StatusIcon status={f.value} size={18} />}
            {f.label} ({count(f.value)})
          </button>
        ))}
      </div>
      </div>
      {error && <p className="error">{error}</p>}
      {products === null ? (
        <div className="skeletons" role="status" aria-label="Produkte werden geladen …">
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton" />
        </div>
      ) : shown.length === 0 ? (
        <div className="stack">
          <p>
            {products.length === 0 ? 'Noch keine Produkte. Prüfe jetzt ein Lebensmittel mit „Prüfen“.' : 'Kein Produkt gefunden. Prüfe die Schreibweise.'}
          </p>
          {(filter || search) && products.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setFilter('')
                setOnlyNew(false)
                setSearch('')
              }}
            >
              Suche und Filter zurücksetzen
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="list-head">
            <p className="list-count">
              {shown.length === 1 ? '1 Produkt' : `${shown.length} Produkte`}
              {filter && (
                <button type="button" className="text-button" onClick={() => setFilter('')}>
                  Filter aufheben
                </button>
              )}
            </p>
            <label className="sort-select">
              <span className="visually-hidden">Sortierung</span>
              <select value={sort} onChange={(e) => chooseSort(e.target.value as 'recent' | 'name')} aria-label="Sortierung">
                <option value="recent">Zuletzt bearbeitet</option>
                <option value="name">Name A–Z</option>
              </select>
            </label>
          </div>
          <ul className="product-list">
            {shown.map((p) => {
              const brand = displayBrand(p.brand)
              const name = displayName(p.name)
              return (
                <li key={p.id}>
                  <button
                    onClick={() => onOpen(p)}
                    className={`product-row st-${p.status}`}
                    aria-label={[name, brand, metaFor(p.status, p.pending_release).label].filter(Boolean).join(', ')}
                  >
                    <Thumb url={p.image_url} letter={name.charAt(0)} />
                    <span className="product-row-text">
                      <strong>
                        {isAdmin && p.reviewed_at === null && <span className="new-tag">Neu</span>}
                        {isAdmin && noteIds.has(p.id) && <span className="new-tag note">Anmerkung</span>}
                        {isAdmin && changes.has(p.id) && <span className="new-tag change">{changes.get(p.id)?.kind === 'pruefen' ? 'Neue Regeln: prüfen' : 'Einstufung geändert'}</span>}
                        {name}
                      </strong>
                      {brand && <span className="product-row-brand">{brand}</span>}
                      <span className="product-row-status">
                        <StatusIcon status={p.status} size={22} /> {metaFor(p.status, p.pending_release).short}
                      </span>
                    </span>
                    <span className="product-row-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}

/** Produktfoto; fehlt es oder lädt es nicht, ein ruhiger Platzhalter mit Anfangsbuchstaben. */
export function Thumb({ url, letter }: { url: string | null; letter: string }) {
  const [broken, setBroken] = useState(false)
  if (url && !broken) return <img className="product-thumb" src={url} alt="" loading="lazy" onError={() => setBroken(true)} />
  return (
    <span className="product-thumb placeholder" aria-hidden="true">
      {letter}
    </span>
  )
}
