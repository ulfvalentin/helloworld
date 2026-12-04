import { track } from '../lib/track'
import { useEffect, useState } from 'react'
import { STATUS_META } from '../lib/classify'
import { repository } from '../lib/repository'
import type { GlutenStatus, Product } from '../types'
import { StatusIcon } from './statusIcons'
import { StatusInfo } from './StatusInfo'

const FILTERS: { value: GlutenStatus | ''; label: string }[] = [
  { value: '', label: 'Alle' },
  { value: 'verified_gluten_free', label: STATUS_META.verified_gluten_free.short },
  { value: 'unverified_gluten_free', label: STATUS_META.unverified_gluten_free.short },
  { value: 'may_contain_gluten', label: STATUS_META.may_contain_gluten.short },
  { value: 'contains_gluten', label: STATUS_META.contains_gluten.short },
  { value: 'unknown', label: STATUS_META.unknown.short },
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
  const newCount = isAdmin ? (products ?? []).filter((p) => p.reviewed_at === null).length : 0
  const filtered = products?.filter((p) => (!filter || p.status === filter) && (!onlyNew || p.reviewed_at === null)) ?? []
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
                    aria-label={[name, brand, STATUS_META[p.status].label].filter(Boolean).join(', ')}
                  >
                    <Thumb url={p.image_url} letter={name.charAt(0)} />
                    <span className="product-row-text">
                      <strong>
                        {isAdmin && p.reviewed_at === null && <span className="new-tag">Neu</span>}
                        {name}
                      </strong>
                      {brand && <span className="product-row-brand">{brand}</span>}
                      <span className="product-row-status">
                        <StatusIcon status={p.status} size={22} /> {STATUS_META[p.status].short}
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
