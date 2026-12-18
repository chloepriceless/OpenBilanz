import { useMemo, useState } from 'react'
import { ArrowRight, ClipboardCopy, FileDown } from 'lucide-react'
import { Button, day, download, money } from '../../packages/ui/index.tsx'
import {
  cents,
  vatCents,
  today,
  type Action,
  type Entry,
  type State,
} from '../../packages/core/schema.ts'
import {
  current,
  elster,
  elsterText,
  frequencyHint,
  periods,
  sameFiling,
  settings,
  sources,
  vatReturn,
} from '../../packages/tax/ustva.ts'

const euroInput = (c: number) => (c < 0 ? '-' : '') + (Math.abs(c) / 100).toFixed(2).replace('.', ',')
export function Vat({
  s,
  owner,
  save,
  inspect,
}: {
  s: State
  owner: boolean
  save: (a: Action) => Promise<void>
  inspect: (e: Entry) => void
}) {
  const list = periods(s)
  const [chosen, choose] = useState(() => current(s, today()).key)
  const key = list.some((p) => p.key === chosen) ? chosen : list[0].key
  const [third, setThird] = useState(''),
    [kz, open] = useState(''),
    [reported, setReported] = useState(''),
    [shownKey, setShownKey] = useState(key),
    [error, setError] = useState(''),
    [copied, copy] = useState(false),
    [filedOn, setFiledOn] = useState(today())
  // Eingaben gehören zu einem Zeitraum. Wechselt er (Auswahl oder neuer Abgaberhythmus), verfallen sie.
  if (shownKey !== key) {
    setShownKey(key)
    setThird('')
    setReported('')
    setError('')
    open('')
  }
  const filings = (s.business?.filings ?? []).filter((f) => f.period === key)
  const last = filings.at(-1)
  // Ohne Eingabe gilt der Drittlandsanteil der zuletzt festgehaltenen Abgabe.
  let drittland = last?.drittland ?? 0
  let inputError = ''
  try {
    if (third.trim() && shownKey === key) drittland = vatCents('84', third)
  } catch (e) {
    inputError = (e as Error).message
  }
  const r = useMemo(() => vatReturn(s, key, drittland), [s, key, drittland])
  const o = settings(s)
  const changed = !!last && !sameFiling(last.values, r.values)
  // Freigestellt ist nur, wer nichts abgeben muss und nichts zu berichtigen hat.
  const exempt = o.small && !r.required && !last
  const shown = r.lines.filter((l) => l.sum || l.line === 50 || l.base?.cents || l.tax?.cents)
  const run = (a: Action) => {
    setError('')
    save(a).catch((e) => setError(e.message))
  }
  return (
    <div className="stack vat">
      <section className="stack">
        <div className="row">
          <h2>Umsatzsteuer-Voranmeldung</h2>
          <span className="pill">
            {o.period === 'quarter' ? 'Vierteljährlich' : 'Monatlich'}
            {o.extension ? ' · Dauerfristverlängerung' : ''} · {o.cash ? 'Ist' : 'Soll'}-Versteuerung
          </span>
        </div>
        <p>
          Aufbereitung der Kennzahlen aus dem Journal nach dem amtlichen Vordruck USt 1 A. OpenBilanz
          übermittelt nichts an das Finanzamt: Die Voranmeldung gibst du selbst über ELSTER ab.
        </p>
        <label>
          Voranmeldungszeitraum
          <select
            value={key}
            onChange={(e) => {
              choose(e.target.value)
              open('')
              setThird('')
            }}
          >
            {list.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
                {(s.business?.filings ?? []).some((f) => f.period === p.key) ? ' · übermittelt' : ''}
              </option>
            ))}
          </select>
        </label>
        {r.deadline && (
          <div className="listline">
            <span>Abgabe und Zahlung bis</span>
            <b>{day(r.deadline.date)}</b>
          </div>
        )}
        {r.deadline && <small>{r.deadline.paragraph}</small>}
        {last && (
          <div className="listline">
            <span>
              Als übermittelt festgehalten am {day(last.date)} von {last.by}
              {last.corrected ? ' (berichtigt)' : ''}
            </span>
            <b>
              {last.reported83 !== undefined ? 'Kz 83 laut eigener Angabe' : 'Kz 83 laut Buchhaltung'} ·{' '}
              {money(last.reported83 ?? last.values['83'] ?? 0)}
            </b>
          </div>
        )}
        {changed && (
          <p role="alert">
            Die Aufbereitung hat sich seit der festgehaltenen Übermittlung geändert. Gleiche die Werte
            mit dem ELSTER-Protokoll ab und prüfe eine Berichtigung (Zeile 10, Kz 10 = 1).
          </p>
        )}
      </section>
      {exempt ? (
        <section className="stack">
          <h2>Kleinunternehmer · § 19 UStG</h2>
          <p>
            Für diesen Zeitraum ist keine Voranmeldung abzugeben: Als Kleinunternehmer weist du keine
            Umsatzsteuer aus und ziehst keine Vorsteuer ab (§ 19 Abs. 1 UStG). Das ändert sich, sobald
            du Steuer auf bezogene § 13b-Leistungen oder innergemeinschaftliche Erwerbe schuldest – dann
            ist die Voranmeldung für diesen Zeitraum abzugeben (§ 18 Abs. 4a UStG).
          </p>
        </section>
      ) : r.blocked.length ? (
        <section className="stack">
          <h2>Aufbereitung gesperrt</h2>
          {r.blocked.map((t) => (
            <p role="alert" key={t}>
              {t}
            </p>
          ))}
          <small>
            Die Kennzahlen dieses Zeitraums wären nicht verlässlich und werden nicht angezeigt.
          </small>
        </section>
      ) : (
        <section className="stack">
          <h2>Kennzahlen · {r.period.label}</h2>
          {o.small && r.required && (
            <p role="alert">
              Als Kleinunternehmer schuldest du in diesem Zeitraum Steuer nach § 13b UStG oder auf
              innergemeinschaftliche Erwerbe. Die Voranmeldung ist insoweit abzugeben (§ 18 Abs. 4a
              UStG); ein Vorsteuerabzug besteht nicht.
            </p>
          )}
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Zeile</th>
                  <th>Bezeichnung</th>
                  <th>Kz</th>
                  <th>Bemessungsgrundlage</th>
                  <th>Kz</th>
                  <th>Steuer</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((l) => {
                  const target = l.base?.kz ?? l.tax?.kz ?? ''
                  const traced = !!target && sources(s, key, target).length > 0
                  return (
                    <tr key={l.line}>
                      <td>{l.line}</td>
                      <td>
                        {traced ? (
                          <button
                            className="underline"
                            aria-expanded={kz === target}
                            onClick={() => open(kz === target ? '' : target)}
                          >
                            {l.label}
                          </button>
                        ) : l.sum ? (
                          <b>{l.label}</b>
                        ) : (
                          l.label
                        )}
                      </td>
                      <td>{l.base?.kz}</td>
                      <td>{l.base && money(l.base.cents)}</td>
                      <td>{l.tax?.kz}</td>
                      <td>{l.tax && (l.sum ? <b>{money(l.tax.cents)}</b> : money(l.tax.cents))}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {kz && (
            <div className="stack" aria-label={'Buchungen zu Kz ' + kz}>
              <h3>Buchungen zu Kz {kz}</h3>
              {sources(s, key, kz).map((e) => (
                <button className="listline" key={e.id} onClick={() => inspect(e)}>
                  <span>
                    <b>{e.text}</b>
                    <small>
                      {day(e.date)} · {e.debit} an {e.credit}
                    </small>
                  </span>
                  <b>{money(e.cents)}</b>
                  <ArrowRight />
                </button>
              ))}
            </div>
          )}
        </section>
      )}
      {!exempt && (r.values['46'] || r.values['84'] || third || last?.drittland) && (
        // Auch bei gesperrter Aufbereitung erreichbar: Eine zu große Eingabe sperrt selbst.
        <section className="stack">
          <label>
            Davon Bauleistungen oder Leistungen aus dem Drittland, netto in € (Kz 84/85)
            <input
              inputMode="decimal"
              value={third}
              placeholder={last?.drittland ? euroInput(last.drittland) : ''}
              onChange={(e) => setThird(e.target.value)}
            />
          </label>
          {inputError && <p role="alert">{inputError}</p>}
        </section>
      )}
      {(r.warnings.length > 0 || r.notes.length > 0) && (
        <section className="stack">
          <h2>Hinweise</h2>
          {r.warnings.map((t) => (
            <p role="alert" key={t}>
              {t}
            </p>
          ))}
          {r.notes.map((t) => (
            <small key={t}>{t}</small>
          ))}
        </section>
      )}
      {(r.required || changed) && !r.blocked.length && !inputError && (
        <section className="stack">
          <h2>Für ELSTER</h2>
          <small>
            Bemessungsgrundlagen in vollen Euro, Steuerbeträge mit Cent (Anleitung zum Vordruck). Die
            Steuer zu Kz 81, 86, 89 und 93 rechnet ELSTER aus der Bemessungsgrundlage. Kz 83 kann
            deshalb um Cent abweichen. Maßgeblich ist der Wert in ELSTER.
          </small>
          {elster(r).map((x) => (
            <div className="listline" key={x.kz}>
              <span>
                Kz {x.kz}
                {x.kz === '83' && r.due !== r.comparison ? ' laut Buchhaltung' : ''}
              </span>
              <b>{x.text}</b>
            </div>
          ))}
          <div className="tools">
            <Button
              onClick={() =>
                navigator.clipboard
                  .writeText(elsterText(r))
                  .then(() => copy(true))
                  .catch(() => setError('Kopieren nicht möglich. Werte bitte von Hand übernehmen.'))
              }
            >
              <ClipboardCopy />
              {copied ? 'Kopiert' : 'Werte kopieren'}
            </Button>
            <Button
              onClick={async () => {
                setError('')
                try {
                  const { vatPDF } = await import('../../packages/tax/ustva-pdf.ts')
                  download(
                    new Uint8Array(await vatPDF(s.company, r)),
                    'UStVA-' + r.period.key + '.pdf',
                    'application/pdf'
                  )
                } catch (e) {
                  setError((e as Error).message)
                }
              }}
            >
              <FileDown />
              PDF herunterladen
            </Button>
          </div>
          {owner && (
            <form
              className="taskform stack"
              onSubmit={(e) => {
                e.preventDefault()
                try {
                  const value = reported.trim() ? vatCents('83', reported) : undefined
                  setError('')
                  save({
                    type: 'fileVat',
                    period: key,
                    date: filedOn,
                    confirm: true,
                    ...(value !== undefined ? { reported83: value } : {}),
                    ...(drittland ? { drittland } : {}),
                  })
                    .then(() => setReported(''))
                    .catch((e) => setError(e.message))
                } catch (e) {
                  setError((e as Error).message)
                }
              }}
            >
              <b>Abgabe festhalten</b>
              <small>
                Erst nach der Übermittlung die Buchhaltungswerte festhalten. Die tatsächlich
                übermittelte Kz 83 kannst du zusätzlich aus dem ELSTER-Protokoll übernehmen. Ein leeres
                Feld bleibt ohne Bestätigung des Betrags.
              </small>
              <div className="tools">
                <label>
                  Übermittelt am
                  <input
                    type="date"
                    value={filedOn}
                    max={today()}
                    onChange={(e) => setFiledOn(e.target.value)}
                  />
                </label>
                <label>
                  Kz 83 laut ELSTER-Protokoll in EUR
                  <input
                    value={reported}
                    placeholder="Optional, Überschuss mit Minus"
                    onChange={(e) => setReported(e.target.value)}
                  />
                </label>
                <Button type="submit" className="primary" disabled={!!inputError}>
                  {last ? 'Berichtigung festhalten' : 'Als übermittelt festhalten'}
                </Button>
              </div>
            </form>
          )}
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      {owner && <VatSettings s={s} run={run} />}
    </div>
  )
}

function VatSettings({ s, run }: { s: State; run: (a: Action) => void }) {
  const o = settings(s)
  const [period, setPeriod] = useState(o.period),
    [extension, setExtension] = useState(o.extension),
    [cash, setCash] = useState(o.cash),
    [special, setSpecial] = useState(o.special ? euroInput(o.special) : ''),
    [error, setError] = useState('')
  const monthly = period === 'month' && extension
  return (
    <section className="stack">
      <h2>Einstellungen zur Voranmeldung</h2>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          setError('')
          try {
            const amount = monthly && special.trim() ? cents(special) : undefined
            run({
              type: 'vatSettings',
              payload: { period, extension, cash, ...(amount ? { special: amount } : {}) },
            })
          } catch (x) {
            setError((x as Error).message)
          }
        }}
      >
        <label>
          Abgaberhythmus
          <select value={period} onChange={(e) => setPeriod(e.target.value as 'month' | 'quarter')}>
            <option value="month">Monat</option>
            <option value="quarter">Kalendervierteljahr</option>
          </select>
        </label>
        <small>{frequencyHint(s.year)}</small>
        <label className="check">
          <input type="checkbox" checked={extension} onChange={(e) => setExtension(e.target.checked)} />
          Dauerfristverlängerung (§ 46 UStDV, Abgabe einen Monat später)
        </label>
        {monthly && (
          <label>
            Festgesetzte Sondervorauszahlung in € (Kz 39, Abzug in der Dezember-Anmeldung)
            <input inputMode="decimal" value={special} onChange={(e) => setSpecial(e.target.value)} />
          </label>
        )}
        <label>
          Versteuerung
          <select value={cash ? 'ist' : 'soll'} onChange={(e) => setCash(e.target.value === 'ist')}>
            <option value="soll">Soll-Versteuerung (§ 13 UStG, Regelfall)</option>
            <option value="ist">Ist-Versteuerung (§ 20 UStG, auf Antrag)</option>
          </select>
        </label>
        {!o.configured && s.original?.firm && (
          <small>Bisher gelten die übernommenen Angaben aus OpenBilanz 2.</small>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="tools">
          <Button type="submit">Einstellungen speichern</Button>
        </div>
      </form>
    </section>
  )
}
