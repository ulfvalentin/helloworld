import { applyUpdate, type ReleaseNote } from '../lib/update'

const fmt = (d: string) => d.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3.$2.$1')

/** „App-Update“: was neu ist, und ein Knopf, der die neue Version lädt. */
export function UpdateDialog({ notes, onClose }: { notes: ReleaseNote[]; onClose: () => void }) {
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="card stack dialog" role="dialog" aria-modal="true" aria-labelledby="update-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="update-title" className="update-title">
          <span className="update-dot" aria-hidden="true" /> Neue Version verfügbar
        </h2>
        {notes.length > 0 ? (
          notes.slice(0, 2).map((n) => (
            <div key={n.date} className="stack" style={{ gap: 6 }}>
              <strong>Neu seit {fmt(n.date)}</strong>
              <ul className="info-notes">
                {n.items.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          ))
        ) : (
          <p>Verbesserungen und Fehlerbehebungen.</p>
        )}
        <button type="button" className="primary" onClick={applyUpdate}>
          Jetzt aktualisieren
        </button>
        <button type="button" className="text-button" onClick={onClose}>
          Später
        </button>
      </div>
    </div>
  )
}
