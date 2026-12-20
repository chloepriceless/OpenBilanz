import { useState } from 'react'
import { ArrowRight, CalendarRange } from 'lucide-react'
import { compareOpening, openingPlan } from '../../packages/accounting/rollover.ts'
import { schema, type State } from '../../packages/core/schema.ts'
import { decryptBackup, isEncryptedBackup } from '../../packages/database/encrypted-backup.ts'
import { Button, Panel, money, download } from '../../packages/ui/index.tsx'
export type Transfer = { mode: 'local' | 'server' | 'demo' | 'vault'; run: () => Promise<void> }

function OpeningCheck({ s, close }: { s: State; close: () => void }) {
  const [result, set] = useState<ReturnType<typeof compareOpening>>()
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const amount = (n: number) => money(Math.abs(n)) + (n > 0 ? ' Soll' : n < 0 ? ' Haben' : '')
  function reset() {
    set(undefined)
    warn('')
  }
  async function compare(form: HTMLFormElement) {
    const data = new FormData(form)
    const file = data.get('source')
    if (!(file instanceof File) || !file.size) return warn('Vorjahressicherung auswählen.')
    reset()
    form.reset()
    wait(true)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const previous = isEncryptedBackup(bytes)
        ? await decryptBackup(bytes, String(data.get('password') ?? ''))
        : schema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
      try {
        set(compareOpening(s, previous))
      } catch (e) {
        warn(e instanceof Error ? e.message : 'Vorjahresdaten prüfen.')
      }
    } catch {
      warn('V3-Sicherung und Sicherungspasswort prüfen. Kein Vergleich durchgeführt.')
    } finally {
      wait(false)
    }
  }
  return (
    <Panel title="Saldenvortrag abgleichen" onClose={close}>
      <p>
        {s.company} · {s.year} wurde aus {s.previous!.year}, Stand {s.previous!.revision}, eröffnet.
        Wähle eine aktuelle Sicherung desselben Vorjahres. Prüfe die Zuordnung auch bei gleichnamigen
        Firmen. Der Vergleich läuft lokal und ändert keine Buchungen.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void compare(e.currentTarget)
        }}
        onChange={reset}
      >
        <label>
          Vorjahressicherung (OB3 oder V3-JSON)
          <input type="file" name="source" accept=".ob3,.json" required disabled={busy} />
        </label>
        <label>
          Sicherungspasswort für OB3
          <input type="password" name="password" autoComplete="off" disabled={busy} />
        </label>
        <Button type="submit" className="primary" disabled={busy}>
          {busy ? 'Vergleich läuft …' : 'Salden vergleichen'}
        </Button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <p>
            Verglichen mit {result.previousYear}, Stand {result.comparedRevision} · {result.accounts}{' '}
            Konten gegen 9000.
          </p>
          <div
            className="opening-result"
            role={
              !result.historyMatched ||
              !result.openItems ||
              result.differences.length ||
              result.openItems.differences.length
                ? 'alert'
                : 'status'
            }
          >
            {!result.historyMatched && (
              <p>
                Für diese Eröffnung fehlt ein Vergleichswert für den bisherigen Änderungsverlauf. Prüfe
                bei gleichnamigen Firmen die Zuordnung der Sicherung.
              </p>
            )}
            {result.differences.length ? (
              <p>
                Abweichende Konten · {result.differences.length}. Prüfe die Salden und dokumentiere
                erforderliche Korrekturen.
              </p>
            ) : (
              <p>Keine Abweichung der Salden gegen 9000 in diesem Vergleich.</p>
            )}
            {!result.openItems ? (
              <p>Der ursprüngliche Postenstand fehlt. Bitte einzeln abgleichen.</p>
            ) : result.openItems.differences.length ? (
              <p>
                Abweichende offene Posten · {result.openItems.differences.length}. Prüfe Zahlungen und
                Stornos im Vorjahr. Vorgänge des Folgejahres bleiben bei diesem Vergleich außen vor.
              </p>
            ) : (
              <p>
                Keine Abweichung der offenen Beträge bei Eröffnung · {result.openItems.count} Posten.
              </p>
            )}
          </div>
          {result.differences.map((r) => (
            <div key={r.account} className="note">
              <b>Konto {r.account}</b>
              <div className="row">
                Vortrag {result.year}
                <b>{amount(r.carried)}</b>
              </div>
              <div className="row">
                Neu berechnet<b>{amount(r.calculated)}</b>
              </div>
              <div className="row">
                Differenz<b>{amount(r.delta)}</b>
              </div>
            </div>
          ))}
          {result.openItems && result.openItems.differences.length > 0 && (
            <>
              <h3>Offene Posten bei Eröffnung</h3>
              {result.openItems.differences.map((r) => (
                <div key={r.direction + r.id} className="note">
                  <b>
                    {r.direction === 'in' ? 'Verbindlichkeit' : 'Forderung'} · {r.number || r.id}
                  </b>
                  <div className="row">
                    Vortrag {result.year}
                    <b>{money(r.carried)}</b>
                  </div>
                  <div className="row">
                    Neu berechnet<b>{money(r.calculated)}</b>
                  </div>
                  <div className="row">
                    Differenz<b>{money(r.delta)}</b>
                  </div>
                </div>
              ))}
            </>
          )}
          <Button
            onClick={() =>
              download(
                JSON.stringify(
                  {
                    ...result,
                    unit: 'Cent',
                    sign: 'Soll positiv, Haben negativ',
                    openItemSign: 'Offene Beträge je Zahlungsrichtung positiv',
                    delta: 'Neu berechnet abzüglich Vortrag',
                  },
                  null,
                  2
                ),
                'Saldenvergleich-' + result.year + '.json'
              )
            }
          >
            Vergleich als JSON herunterladen
          </Button>
          <small>
            Der Bericht enthält Firma, abweichende Salden und betroffene Rechnungskennungen im Klartext.
          </small>
        </>
      )}
    </Panel>
  )
}

export function Rollover({ s, transfer }: { s: State; transfer: Transfer }) {
  const [show, set] = useState(false),
    [check, showCheck] = useState(false),
    [accepted, accept] = useState(false),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const info = openingPlan(s),
    server = transfer.mode === 'server'
  function close() {
    set(false)
    accept(false)
    warn('')
  }
  async function create() {
    wait(true)
    try {
      await transfer.run()
      close()
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Übernahme fehlgeschlagen')
    } finally {
      wait(false)
    }
  }
  return (
    <section>
      <div className="tools">
        <CalendarRange />
        <h2>Jahreswechsel</h2>
      </div>
      <p>
        Kontensalden, offene Posten und Anlagen für {info.year} vorbereiten. Das Vorjahr bleibt
        erhalten.
      </p>
      <Button onClick={() => set(true)}>
        Folgejahr vorbereiten
        <ArrowRight />
      </Button>
      {s.previous && <Button onClick={() => showCheck(true)}>Saldenvortrag abgleichen</Button>}
      {s.previous && check && <OpeningCheck key={s.revision} s={s} close={() => showCheck(false)} />}
      {show && (
        <Panel title={'Eröffnung ' + info.year} onClose={close}>
          <h3>
            {s.company} · Stand {s.revision}
          </h3>
          <div className="note">
            <div className="row">
              Saldo Konto 9000<b>{money(info.control)}</b>
            </div>
            <div className="row">
              Ergebnisvortrag<b>{money(info.result)}</b>
            </div>
            <div className="row">
              Forderungen<b>{money(info.receivables)}</b>
            </div>
            <div className="row">
              Verbindlichkeiten<b>{money(info.payables)}</b>
            </div>
          </div>
          <details open>
            <summary>{info.rows.length} Eröffnungsbuchungen prüfen</summary>
            {info.rows.map((r, i) => (
              <div className="listline" key={i}>
                <span>
                  {r.text}
                  <small>
                    Soll {r.debit} an Haben {r.credit}
                  </small>
                </span>
                <b>{money(r.cents)}</b>
              </div>
            ))}
          </details>
          <p>
            {info.invoices} offene Posten und {info.assets} laufende Anlagen werden übernommen. Regeln,
            laufende Serien, fortgeführte Verzeichnispositionen und offene Aufgaben kommen mit.
            Belegdateien, Entwürfe und Bankumsätze bleiben im Vorjahr.
          </p>
          {info.warnings.map((x) => (
            <p className="note" key={x}>
              {x}
            </p>
          ))}
          {info.issues.map((x) => (
            <p role="alert" key={x}>
              {x}
            </p>
          ))}
          <p>
            {server
              ? 'Die V3-Datei enthält Firmendaten im Klartext. Geschützt speichern und als neuen Mandanten auf dem Server wiederherstellen.'
              : transfer.mode === 'vault'
                ? 'Das Folgejahr wird als eigener verschlüsselter Arbeitsbereich angelegt. Freigaben separat vergeben.'
                : transfer.mode === 'demo'
                  ? 'Das Folgejahr öffnet sich als flüchtiges Beispiel. Beim Neuladen werden die Beispieldaten zurückgesetzt.'
                  : 'Ein eigener Arbeitsbereich wird in diesem Browser angelegt. Spätere Änderungen im Vorjahr werden nicht synchronisiert.'}
          </p>
          <label className="check">
            <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} />
            Ich habe Salden und Übernahme geprüft.
          </label>
          {error && <p role="alert">{error}</p>}
          <Button
            disabled={!accepted || !!info.issues.length || busy}
            className="primary"
            onClick={create}
          >
            {server
              ? 'Folgejahr herunterladen'
              : transfer.mode === 'demo'
                ? 'Folgejahr ausprobieren'
                : 'Folgejahr anlegen'}
          </Button>
        </Panel>
      )}
    </section>
  )
}
