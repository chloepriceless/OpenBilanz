import { folderBook } from '../../packages/database/v2-folder.ts'
import { useEffect, useState } from 'react'
import {
  browserV2,
  fileCount,
  firmOf,
  openV2,
  saveV2,
  v2Book,
  type V2Book,
  type V2Record,
} from '../../packages/database/v2.ts'
import { asText, manual, sections, statement } from '../../packages/accounting/statements.ts'
import { Button, day, download, Panel } from '../../packages/ui/index.tsx'
import { Report } from './statements.tsx'
import { id, check } from '../../packages/core/schema.ts'

function Direct({
  firm,
  closing,
  apply,
  cancel,
}: {
  firm: V2Record
  closing: V2Record
  apply: (a: V2Record) => void
  cancel: () => void
}) {
  const [error, warn] = useState('')
  let data
  try {
    data = statement(firm, closing)
  } catch {
    return (
      <>
        <p role="alert">Diese Positionen können nicht bearbeitet werden.</p>
        <Button onClick={cancel}>Zurück</Button>
      </>
    )
  }
  const { a } = data
  const groups = sections(a)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const read = (key: string) => String(form.get(key) ?? '').trim()
        const values = structuredClone(a.werte)
        const capital = { ...a.kapital }
        function assign(to: typeof capital, k: string) {
          if (read(k) === asText(to[k])) return
          if (read(k)) to[k] = read(k)
          else delete to[k]
        }
        for (const k of ['gezeichnet', 'eingezahlt', 'eingefordertOffen']) assign(capital, k)
        for (const { side, rows } of groups)
          for (const p of rows) if (manual(p)) assign(values[side], p.id)
        const stichtag = read('stichtag')
        const next = {
          ...closing,
          stichtag,
          ...(a.art === 'JAHRESABSCHLUSS' ? { gjVon: read('gjVon'), gjBis: stichtag } : {}),
          werte: { ...(closing.werte as V2Record), ...values },
          kapital: capital,
          notizen: read('notizen'),
          geaendertAm: new Date().toISOString(),
        }
        try {
          statement(firm, next)
          apply(next)
        } catch {
          warn('Bitte Eurobeträge mit höchstens zwei Nachkommastellen eintragen.')
        }
      }}
    >
      <h3>Direkteingabe in Euro</h3>
      <div className="statement-grid">
        {a.art === 'JAHRESABSCHLUSS' && (
          <label>
            Beginn des Geschäftsjahrs
            <input type="date" name="gjVon" defaultValue={a.gjVon} required />
          </label>
        )}
        <label>
          Stichtag
          <input type="date" name="stichtag" defaultValue={a.stichtag} required />
        </label>
        {Object.entries({
          gezeichnet: 'Gezeichnetes Kapital',
          eingezahlt: 'Eingezahlt',
          eingefordertOffen: 'Eingefordert und offen',
        }).map(([k, label]) => (
          <label key={k}>
            {label}
            <input inputMode="decimal" name={k} defaultValue={asText(a.kapital[k])} />
          </label>
        ))}
      </div>
      <p className="note">
        Erfasste Unterpositionen ersetzen den Betrag der übergeordneten Zeile, auch bei einer Null.
        Leere Felder zählen als nicht erfasst.
      </p>
      {groups.map(({ name, side, rows }) => (
        <details key={side}>
          <summary>{name} bearbeiten</summary>
          {rows.filter(manual).map((p) => (
            <label className="statement-line" key={p.id}>
              <span style={{ paddingInlineStart: 12 * p.level }}>
                {p.nr} {p.label}
              </span>
              <input
                aria-label={p.id + ' · ' + p.label}
                inputMode="decimal"
                name={p.id}
                defaultValue={asText(a.werte[side][p.id])}
              />
            </label>
          ))}
        </details>
      ))}
      <label>
        Notizen
        <textarea name="notizen" defaultValue={asText(closing.notizen)} />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="tools">
        <Button type="submit" className="primary">
          Änderungen übernehmen
        </Button>
        <Button onClick={cancel}>Abbrechen</Button>
      </div>
    </form>
  )
}

function Journal({ entries }: { entries: V2Record[] }) {
  const [term, search] = useState(''),
    [limit, more] = useState(40)
  const matches = entries.filter((b) =>
    [b.datum, b.soll, b.haben, b.text, b.betrag]
      .map(asText)
      .join(' ')
      .toLowerCase()
      .includes(term.toLowerCase())
  )
  return (
    <details>
      <summary>Journal ansehen · {entries.length} Buchungen</summary>
      <label>
        Buchungen durchsuchen
        <input value={term} onChange={(e) => search(e.target.value)} />
      </label>
      {matches.slice(0, limit).map((b, i) => (
        <div className="statement-line" key={i}>
          <span>
            {day(asText(b.datum))} · {asText(b.soll)} an {asText(b.haben)} · {asText(b.text)}
            {b.fest === true ? ' · festgeschrieben' : ''}
          </span>
          <b>{asText(b.betrag)} €</b>
        </div>
      ))}
      {matches.length > limit && <Button onClick={() => more(limit + 40)}>Weitere Buchungen</Button>}
      <p>Zum Weiterbuchen alle Jahresakten in V3 übernehmen.</p>
    </details>
  )
}

export function V2Workspace({
  close,
  archive,
}: {
  close: () => void
  archive: (book: V2Book) => Promise<void>
}) {
  const [book, set] = useState<V2Book>(),
    [index, choose] = useState(0),
    [file, select] = useState<File>()
  const [error, warn] = useState(''),
    [busy, working] = useState(false),
    [editing, edit] = useState(false),
    [dirty, change] = useState(false)
  const [password, secret] = useState(''),
    [repeat, confirmPassword] = useState('')
  const a = book?.abschluesse[index]
  const firm = book && a ? firmOf(book, a) : {}
  const pending = editing || dirty
  useEffect(() => {
    if (!pending) return
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [pending])
  async function run(task: () => Promise<void>) {
    working(true)
    warn('')
    try {
      await task()
      secret('')
      confirmPassword('')
    } catch (e) {
      warn(
        e instanceof Error && e.name === 'Error'
          ? e.message
          : 'Dateiformat oder Passwort prüfen. Der bisherige Stand bleibt unverändert.'
      )
    } finally {
      working(false)
    }
  }
  return (
    <Panel
      title="V2-Datei öffnen"
      onClose={() => {
        if (!busy && (!pending || window.confirm('Ungesicherte Änderungen verwerfen?'))) close()
      }}
    >
      <div className="v2-workspace statement stack">
        {book && !a ? (
          <div className="block">
            <p>
              Dieser Bestand enthält noch keinen Abschluss. Du kannst einen in den Jahresakten anlegen.
            </p>
            <Button disabled={busy} onClick={() => run(() => archive(book))}>
              Als V3-Jahresakten übernehmen
            </Button>
          </div>
        ) : !book || !a ? (
          <>
            <p>
              Öffne eine Sicherung direkt auf diesem Gerät. Das Original und dein V3-Arbeitsbereich
              bleiben unverändert.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (file)
                  run(async () => set(await openV2(new Uint8Array(await file.arrayBuffer()), password)))
              }}
            >
              <label>
                V2-Datei (OBZ oder JSON)
                <input
                  type="file"
                  accept=".obz,.json"
                  disabled={busy}
                  onChange={(e) => select(e.target.files?.[0])}
                />
              </label>
              <label>
                Passwort der Datei (falls verschlüsselt)
                <input
                  type="password"
                  autoComplete="off"
                  disabled={busy}
                  value={password}
                  onChange={(e) => secret(e.target.value)}
                />
              </label>
              <Button type="submit" className="primary" disabled={!file || busy}>
                Datei öffnen
              </Button>
            </form>
            <details>
              <summary>Datenordner des lokalen V2-Servers öffnen</summary>
              <p>
                Wähle die vollständige Kopie des Ordners <code>data</code> mit allen Mandanten. V3 liest
                die Dateien lokal auf diesem Gerät.
              </p>
              <label>
                V2-Datenordner
                <input
                  type="file"
                  multiple
                  {...{ webkitdirectory: '' }}
                  disabled={busy}
                  onChange={(e) => {
                    const list = Array.from(e.currentTarget.files ?? [])
                    e.currentTarget.value = ''
                    if (list.length)
                      run(async () =>
                        set(
                          await folderBook(
                            list.map((f) => ({
                              path: f.webkitRelativePath.split('/').slice(1).join('/'),
                              read: async () => new Uint8Array(await f.arrayBuffer()),
                            }))
                          )
                        )
                      )
                  }}
                />
              </label>
            </details>
            <Button disabled={busy} onClick={() => run(async () => set(await browserV2()))}>
              V2-Daten aus diesem Browser lesen
            </Button>
            <small>
              Funktioniert im bisherigen Browserprofil unter derselben Webadresse. Die Datenbank wird
              nur gelesen.
            </small>
            <details>
              <summary>Neue Bilanz direkt erfassen</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = new FormData(e.currentTarget),
                    year = Number(form.get('year'))
                  set(
                    v2Book({
                      unternehmen: { name: form.get('name') },
                      abschluesse: [
                        {
                          id: 'A-' + id(),
                          art: form.get('art'),
                          guvVerfahren: form.get('method'),
                          stichtag: year + '-12-31',
                          gjVon: year + '-01-01',
                          gjBis: year + '-12-31',
                          status: 'ENTWURF',
                          erfassungsmodus: 'DIREKT',
                          groessenklasse: form.get('size'),
                          buchungen: [],
                        },
                      ],
                    })
                  )
                  secret('')
                  warn('')
                  edit(true)
                  change(true)
                }}
              >
                <label>
                  Firma
                  <input name="name" required />
                </label>
                <div className="statement-grid">
                  <label>
                    Jahr
                    <input
                      name="year"
                      type="number"
                      min="1900"
                      max="2099"
                      defaultValue={new Date().getFullYear()}
                      required
                    />
                  </label>
                  <label>
                    Abschlussart
                    <select name="art">
                      <option value="JAHRESABSCHLUSS">Jahresabschluss</option>
                      <option value="EROEFFNUNGSBILANZ">Eröffnungsbilanz</option>
                    </select>
                  </label>
                  <label>
                    Größenklasse
                    <select name="size">
                      {['KLEINST', 'KLEIN', 'MITTEL', 'GROSS'].map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    GuV-Verfahren
                    <select name="method">
                      <option>GKV</option>
                      <option>UKV</option>
                      <option>KLEINST</option>
                    </select>
                  </label>
                </div>
                <Button disabled={busy} type="submit">
                  Bilanz anlegen
                </Button>
              </form>
            </details>
          </>
        ) : (
          <>
            <label>
              Firma und Abschluss
              <select
                disabled={editing || busy}
                value={index}
                onChange={(e) => {
                  choose(+e.target.value)
                  warn('')
                }}
              >
                {book.abschluesse.map((row, i) => (
                  <option value={i} key={i}>
                    {asText(firmOf(book, row).name) || asText(row.mandantId)} ·{' '}
                    {asText(row.bezeichnung) || asText(row.art)} · {day(asText(row.stichtag))}
                  </option>
                ))}
              </select>
            </label>
            {!editing && (
              <div className="block">
                <b>Vollständig in V3 weiterarbeiten</b>
                <p>
                  {fileCount(book)}. V3 legt eine lokale Kopie im Browser an. Geschäftsjahre, eigene
                  Konten, Rechnungen und Belegverweise bleiben zusammen. Die Quelldaten bleiben
                  unverändert.
                </p>
                <Button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await archive(book)
                      change(false)
                    })
                  }
                >
                  Als V3-Jahresakten übernehmen
                </Button>
              </div>
            )}
            {editing ? (
              <Direct
                firm={firm}
                closing={a}
                cancel={() => edit(false)}
                apply={(next) => {
                  set({
                    ...book,
                    abschluesse: book.abschluesse.map((row, i) => (i === index ? next : row)),
                  })
                  edit(false)
                  change(true)
                }}
              />
            ) : (
              <>
                {dirty && (
                  <p className="note">
                    Änderungen nur im Arbeitsspeicher. Sichere die Datei vor dem Schließen.
                  </p>
                )}
                <div className="tools">
                  {(a.erfassungsmodus === 'DIREKT' ||
                    (!a.erfassungsmodus && !(Array.isArray(a.buchungen) && a.buchungen.length))) &&
                    (!a.status || a.status === 'ENTWURF') && (
                      <Button disabled={busy} onClick={() => edit(true)}>
                        Positionen bearbeiten
                      </Button>
                    )}
                </div>
                <details open={dirty}>
                  <summary>Als verschlüsselte OBZ sichern</summary>
                  <p>
                    Enthält alle Firmen und Abschlüsse dieser Sicherung. Exportangaben für PDF und XML
                    werden separat behandelt.
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      run(async () => {
                        check(password === repeat, 'Die Passwörter stimmen nicht überein.')
                        const bytes = await saveV2(book, password)
                        download(
                          new Uint8Array(bytes),
                          'OpenBilanz-Kopie.obz',
                          'application/octet-stream'
                        )
                        change(false)
                      })
                    }}
                  >
                    <div className="statement-grid">
                      {['Neues Passwort (mindestens 14 Zeichen)', 'Passwort bestätigen'].map(
                        (label, i) => (
                          <label key={label}>
                            {label}
                            <input
                              autoComplete="new-password"
                              type="password"
                              required
                              minLength={14}
                              disabled={busy}
                              value={i ? repeat : password}
                              onChange={(e) => (i ? confirmPassword : secret)(e.target.value)}
                            />
                          </label>
                        )
                      )}
                    </div>
                    <Button disabled={busy} type="submit">
                      OBZ herunterladen
                    </Button>
                  </form>
                </details>
                {Array.isArray(a.buchungen) && a.buchungen.length > 0 && (
                  <Journal key={'j' + index} entries={a.buchungen} />
                )}
                {asText(a.notizen) && <p>{asText(a.notizen)}</p>}
                <Report
                  key={index + '-' + asText(a.gjVon) + '-' + asText(a.stichtag)}
                  firm={firm}
                  closing={a}
                />
              </>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Panel>
  )
}
