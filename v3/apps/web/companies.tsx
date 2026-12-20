import { useState, useEffect } from 'react'
import { Star, Building2, ArrowRight, Plus } from 'lucide-react'
import { Button, money } from '../../packages/ui/index.tsx'
import type { WorkspaceSummary } from '../../packages/reporting/index.ts'
const roles = { owner: 'Inhaber', approve: 'Freigabe', draft: 'Entwürfe', read: 'Lesen' }
export function Companies({
  user,
  active,
  remote,
  list,
  enter,
  create,
}: {
  user: string
  active: string
  remote: boolean
  list: () => Promise<WorkspaceSummary[]>
  enter: (key: string) => Promise<void>
  create: () => void
}) {
  const [rows, set] = useState<WorkspaceSummary[]>(),
    [error, fail] = useState(''),
    [year, filter] = useState(''),
    [search, query] = useState(''),
    [busy, wait] = useState(false)
  // The same server login has a separate access reference in each workspace.
  // A display name is not a unique identifier, even on a single server.
  const starKey = (row: WorkspaceSummary) =>
    'ob3.favorite.' + JSON.stringify([remote ? 'server' : false, row.accessId ?? user, row.tenant])
  const [favorites, mark] = useState<string[]>([])
  useEffect(() => {
    let live = true
    list()
      .then((result) => {
        if (live) {
          set(result)
          try {
            mark(result.filter((x) => localStorage.getItem(starKey(x)) === '1').map((x) => x.tenant))
          } catch {
            fail('Favoriten konnten in diesem Browser nicht geladen werden.')
          }
        }
      })
      .catch(() => {
        if (live) fail('Firmen konnten nicht geladen werden.')
      })
    return () => {
      live = false
    }
  }, [list, remote, user])
  const visible = rows
    ?.filter(
      (r) =>
        (!year || String(r.year) === year) &&
        r.company.toLowerCase().includes(search.trim().toLowerCase())
    )
    .sort(
      (a, b) =>
        Number(favorites.includes(b.tenant)) - Number(favorites.includes(a.tenant)) ||
        a.company.localeCompare(b.company, 'de') ||
        b.year - a.year
    )
  return (
    <div className="stack">
      <section>
        <div className="row">
          <h2>{remote ? 'Freigegebene Firmen' : 'Firmen in diesem Browser'}</h2>
          <Button onClick={create}>
            <Plus />
            {remote ? 'Zugang wechseln' : 'Firma anlegen oder importieren'}
          </Button>
        </div>
        <p>
          Jede Karte zeigt ein eigenes Geschäftsjahr. Mit dem Stern setzt du häufig genutzte Firmen nach
          oben.
        </p>
        <div className="tools">
          <input
            type="search"
            aria-label="Firma suchen"
            placeholder="Firma suchen"
            value={search}
            onChange={(e) => query(e.target.value)}
          />
          <select aria-label="Jahr filtern" value={year} onChange={(e) => filter(e.target.value)}>
            <option value="">Alle Jahre</option>
            {[...new Set(rows?.map((r) => r.year))]
              .sort((a, b) => b - a)
              .map((y) => (
                <option key={y}>{y}</option>
              ))}
          </select>
        </div>
      </section>
      {error && <p role="alert">{error}</p>}
      {!rows && !error && <p>Firmen werden geladen …</p>}
      {visible?.length === 0 && <p>Keine passende Firma gefunden.</p>}
      <div className="company-grid">
        {visible?.map((r) => {
          const selected = active === r.tenant,
            star = favorites.includes(r.tenant)
          return (
            <section className={'company-card ' + (selected ? 'current' : '')} key={r.tenant}>
              <div className="row">
                <span className="ico green">
                  <Building2 />
                </span>
                <small>
                  {roles[r.role]} · {r.year}
                </small>
                <Button
                  aria-label={'Favorit ' + r.company + ' ' + r.year}
                  aria-pressed={star}
                  onClick={() => {
                    try {
                      if (star) localStorage.removeItem(starKey(r))
                      else localStorage.setItem(starKey(r), '1')
                      fail('')
                    } catch {
                      fail('Favorit konnte in diesem Browser nicht gespeichert werden.')
                      return
                    }
                    mark(star ? favorites.filter((x) => x !== r.tenant) : [...favorites, r.tenant])
                  }}
                >
                  <Star fill={star ? 'currentColor' : 'none'} />
                </Button>
              </div>
              <h2>{r.company}</h2>
              <small>Bankkonten · 1800 bis 1850</small>
              <strong>{money(r.cash)}</strong>
              <p>
                {r.drafts} Entwürfe · {r.unmatched} Bankumsätze offen · {r.open} offene Posten
              </p>
              <Button
                className={selected ? '' : 'primary'}
                disabled={busy || selected}
                onClick={async () => {
                  wait(true)
                  fail('')
                  try {
                    await enter(r.tenant)
                  } catch {
                    fail('Wechsel fehlgeschlagen. Zugang prüfen.')
                  } finally {
                    wait(false)
                  }
                }}
              >
                {selected ? 'Aktiv' : 'Öffnen'}
                {!selected && <ArrowRight />}
              </Button>
            </section>
          )
        })}
      </div>
    </div>
  )
}
