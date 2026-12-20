import { JournalReport } from './statements.tsx'
import type { ReceiptOptions } from '../../packages/accounting/datev.ts'
import type { Client } from '../../packages/sdk/index.ts'
import { MonthAnalysis } from './month-analysis.tsx'
import { MonthGuide } from './month-guide.tsx'
import type { Transfer } from './rollover.tsx'
import { Annual } from './annual.tsx'
import { useState } from 'react'
import {
  ArrowRight,
  CircleCheck,
  CircleDashed,
  FileDown,
  LockKeyhole,
  ShieldCheck,
  CircleAlert,
} from 'lucide-react'
import { balance } from '../../packages/accounting/index.ts'
import { monthStatus } from '../../packages/accounting/closing.ts'
import { datevBatch } from '../../packages/accounting/datev.ts'
import { evidence, matchesProof } from '../../packages/accounting/seal.ts'
import { estimate, estimateBlock, deadlines } from '../../packages/tax/index.ts'
import { comparison } from '../../packages/database/migration.ts'
import { Button, day, download, Jump, money, Panel } from '../../packages/ui/index.tsx'
import type { State, Action } from '../../packages/core/schema.ts'
import { months } from './months.ts'

function Year({ s }: { s: State }) {
  const b = balance(s),
    tax = estimate(s),
    diff = comparison(s)
  return (
    <div className="stack">
      <section>
        <h2>Vorläufige Journalbilanz</h2>
        {diff && (
          <p className="note">
            Importierte Aktiva {money(diff.previous * 100)} ·{' '}
            {diff.equal ? 'Summen stimmen überein' : 'Abweichung zum importierten Stand prüfen'}
          </p>
        )}
        {b.unknown.length > 0 && <p role="alert">Ohne Zuordnung · {b.unknown.join(', ')}</p>}
        {Object.entries({
          Aktiva: b.bilanz.summeAktiva,
          Passiva: b.bilanz.summePassiva,
          Differenz: b.bilanz.differenz,
          Ergebnis: b.guv.jahresergebnis,
        }).map(([name, value]) => (
          <div className="listline" key={name}>
            <span>{name}</span>
            <b>{money(value * 100)}</b>
          </div>
        ))}
        {tax ? (
          <details>
            <summary>Steuermodell · unverbindliche Vorschau</summary>
            <p>
              Vereinfachte Berechnung mit Standardannahmen des bisherigen Rechenkerns und dem
              Journalergebnis. Individuelle Anpassungen sind nicht berücksichtigt.
            </p>
            <p>
              KSt {money(tax.kst.betrag * 100)} · Soli {money(tax.kst.soli * 100)} · GewSt{' '}
              {money(tax.gewst.betrag * 100)}
            </p>
          </details>
        ) : s.profile !== 'solo' ? (
          <p>{estimateBlock(s)}</p>
        ) : (
          <p>
            Einzelunternehmen · Die EÜR-Arbeitsübersicht findest du unter Betrieb. Eine persönliche
            Steuerberechnung ist nicht enthalten.
          </p>
        )}
      </section>
      {s.profile !== 'solo' && (
        <section>
          <h2>Fristen</h2>
          {deadlines(s).map((f, i) => (
            <p key={i}>
              {day(f.frist)} · {f.titel}
            </p>
          ))}
        </section>
      )}
    </div>
  )
}

function Proof({ s, seal }: { s: State; seal: State['seals'][number] }) {
  const [verified, set] = useState<boolean>()
  const journal = evidence(s, seal)
  async function compare(file?: File) {
    set(undefined)
    if (!file) return
    try {
      const proof = JSON.parse(await file.text())
      set(matchesProof(s, proof, seal))
    } catch {
      set(false)
    }
  }
  return (
    <div className="note">
      <b>Festgeschrieben von {seal.by}</b>
      <p>{new Date(seal.at).toLocaleString('de-DE')}</p>
      <small>SHA-256 · {seal.hash}</small>
      <small>
        {seal.format === 5
          ? 'Format 5 · einschließlich Bankumsätzen, Rechnungsdaten, Steuerfeldern und bisherigem Protokoll. Nachweis getrennt und schreibgeschützt archivieren.'
          : seal.format === 4
            ? 'Format 4 · einschließlich Rechnungsdaten, Steuerfeldern und bisherigem Protokoll. Nachweis getrennt und schreibgeschützt archivieren.'
            : seal.format === 3
              ? 'Format 3 · einschließlich Steuerfeldern und bisherigem Protokoll. Nachweis getrennt und schreibgeschützt archivieren.'
              : 'Älteres Nachweisformat. Steuerfelder und Änderungsverlauf zusätzlich abgleichen.'}
      </small>
      <p>Prüfnachweis mit Buchungstexten separat aufbewahren.</p>
      <Button
        onClick={() =>
          download(
            JSON.stringify({ hash: seal.hash, journal }, null, 2),
            'Journalnachweis-' + s.year + '-' + String(seal.month).padStart(2, '0') + '.json'
          )
        }
      >
        <FileDown />
        Prüfnachweis
      </Button>
      <details>
        <summary>Gespeicherten Nachweis vergleichen</summary>
        <label>
          Prüfnachweis auswählen
          <input type="file" accept=".json" onChange={(e) => void compare(e.target.files?.[0])} />
        </label>
        {verified === true && (
          <p className="green" aria-live="polite">
            Journal und Prüfsumme stimmen überein.
          </p>
        )}
        {verified === false && <p role="alert">Die Datei passt nicht zu diesem Monatsabschluss.</p>}
      </details>
    </div>
  )
}
type Status = ReturnType<typeof monthStatus>
function statusLabel(m: Status) {
  if (m.hash) return 'Festgeschrieben'
  if (m.closed) return 'Gesperrt'
  if (!m.inYear) return 'Vor Geschäftsjahresbeginn'
  if (!m.canClose) return 'Offen'
  return m.entries ? 'Bereit' : 'Leer'
}
function Batch({
  s,
  info,
  close,
  receipts,
}: {
  s: State
  info: Status
  close: () => void
  receipts?: ReceiptOptions
}) {
  const [error, fail] = useState('')
  const [advisor, setAdvisor] = useState(''),
    [client, setClient] = useState('')
  return (
    <Panel title="DATEV-Export" onClose={close}>
      <h3>
        {s.company} · {info.period}
      </h3>
      <p>
        {info.entries} {info.entries === 1 ? 'Buchung' : 'Buchungen'} · {statusLabel(info)}. Der Stapel
        enthält das Monatsjournal mit Gegenbuchungen, ohne Belegdateien. Buchungstexte werden auf 60
        Zeichen begrenzt.
      </p>
      {receipts?.receiptPosition && (
        <p>
          Die Belegposition zählt zur Textlänge. Beim Einlesen wird auch „1. Rate“ als Position 1 und
          Text „Rate“ erkannt.
        </p>
      )}
      {!info.hash && (
        <p className="note">Vorläufiger Stand. Der Monat ist noch nicht festgeschrieben.</p>
      )}
      <label>
        Beraternummer
        <input inputMode="numeric" value={advisor} onChange={(e) => setAdvisor(e.target.value)} />
      </label>
      <label>
        Mandantennummer
        <input inputMode="numeric" value={client} onChange={(e) => setClient(e.target.value)} />
      </label>
      <p>
        EXTF · CSV in UTF-8. Bitte vor der Übernahme in der Kanzlei prüfen. Der Download übermittelt
        keine Daten.
      </p>
      {error && <p role="alert">{error}</p>}
      <Button
        className="primary"
        disabled={![client, advisor].every((x) => /^\d+$/.test(x))}
        onClick={() => {
          try {
            download(
              datevBatch(s, info.month, advisor, client, receipts),
              'EXTF_Buchungsstapel_' + info.period + '.csv',
              'text/csv;charset=utf-8'
            )
            close()
          } catch (e) {
            fail(e instanceof Error ? e.message : 'Export fehlgeschlagen')
          }
        }}
      >
        <FileDown />
        Stapel herunterladen
      </Button>
    </Panel>
  )
}

export function Closing({
  client,
  receipts,
  model,
  step,
  move,
  annual,
  toggle,
  s,
  approve,
  owner,
  save,
  go,
  month,
  select,
  transfer,
}: {
  client?: Client
  receipts?: ReceiptOptions
  model?: string
  step: number
  move: (i: number) => void
  transfer?: Transfer
  s: State
  approve: boolean
  owner: boolean
  annual: boolean
  toggle: (value: boolean) => void
  save: (a: Action) => Promise<void>
  go: (page: string, month: number) => void
  month: number
  select: (m: number) => void
}) {
  const [report, setReport] = useState(false)
  const year = months.map((_, i) => monthStatus(s, i + 1)),
    info = year[month - 1]
  const seal = s.seals.find((x) => x.month === month)
  const [panel, setPanel] = useState(''),
    [error, setError] = useState(''),
    [accepted, accept] = useState(false)
  const title = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(
    new Date(s.year, month - 1, 1)
  )
  function close() {
    setPanel('')
    setError('')
    accept(false)
  }
  async function submit(action: Action) {
    try {
      await save(action)
      close()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const checks = [
    { label: 'Bankumsätze ohne Zuordnung', count: info.unmatched, page: 'Bank' },
    { label: 'Buchungen und Importe zur Freigabe', count: info.drafts, page: 'Posteingang' },
    { label: 'Buchungen ohne Beleg', count: info.missing, page: 'Fehlende Belege', optional: true },
    ...(info.invalid
      ? [{ label: 'Konten oder Datum prüfen', count: info.invalid, page: 'Journal' }]
      : []),
  ]
  return (
    <div className="closing">
      <div className="segments closing-tabs">
        <Button
          aria-pressed={!report && !annual}
          onClick={() => {
            setReport(false)
            toggle(false)
          }}
        >
          Monate
        </Button>
        <Button
          aria-pressed={!report && annual}
          onClick={() => {
            setReport(false)
            toggle(true)
          }}
        >
          Jahresabschluss
        </Button>
        <Button aria-pressed={report} onClick={() => setReport(true)}>
          E-Bilanz
        </Button>
      </div>
      {report ? (
        <JournalReport s={s} />
      ) : annual ? (
        <Annual
          transfer={transfer}
          s={s}
          go={go}
          monthly={(m) => {
            if (m) select(m)
            toggle(false)
            window.scrollTo(0, 0)
          }}
        />
      ) : (
        <>
          <section className="calendar">
            <div className="row">
              <h2>Monatsabschluss</h2>
              <small>
                {year.filter((m) => m.inYear && m.hash).length} von{' '}
                {year.filter((m) => m.inYear).length} Monaten festgeschrieben
              </small>
              {step < 0 && (
                <Button className="primary" onClick={() => move(seal ? 4 : 0)}>
                  Geführt prüfen <ArrowRight />
                </Button>
              )}
            </div>
            <div role="group" aria-label="Abschlussmonat" className="periods">
              {year.map((m) => {
                const Icon = m.hash
                  ? ShieldCheck
                  : m.closed
                    ? LockKeyhole
                    : !m.canClose
                      ? CircleAlert
                      : m.entries
                        ? CircleCheck
                        : CircleDashed
                return (
                  <button
                    key={m.month}
                    aria-pressed={month === m.month}
                    aria-label={months[m.month - 1] + ' · ' + statusLabel(m)}
                    onClick={() => {
                      close()
                      select(m.month)
                    }}
                    data-state={statusLabel(m)}
                  >
                    <Icon />
                    {months[m.month - 1]}
                  </button>
                )
              })}
            </div>
          </section>
          {step < 0 && (
            <MonthAnalysis
              key={JSON.stringify([month, s.revision, model])}
              s={s}
              month={month}
              go={go}
              client={client}
              model={model}
            />
          )}
          {step >= 0 && <MonthGuide info={info} step={step} move={move} go={go} finish={owner} />}
          {(step < 0 || step === 4) && (
            <div className="closing-grid">
              <section>
                <div className="row">
                  <h2>{title}</h2>
                  <span className={info.canFinalize || seal ? 'pill' : 'badge'}>
                    {statusLabel(info)}
                  </span>
                </div>
                {!info.ended && <p>Die Festschreibung ist erst nach Monatsende möglich.</p>}
                {info.depreciationDue && (
                  <p>Vor der Festschreibung die offenen Abschreibungen buchen.</p>
                )}
                <div className="month-volume">
                  <div>
                    <small>Buchungsvolumen</small>
                    <strong>{money(info.turnover)}</strong>
                  </div>
                  <Jump
                    text={info.entries + (info.entries === 1 ? ' Buchung' : ' Buchungen')}
                    onClick={() => go('Journal', month)}
                  />
                </div>
                <h3>Prüfliste</h3>
                {checks.map((row) => (
                  <button
                    key={row.page}
                    className="listline"
                    disabled={!row.count}
                    onClick={() => go(row.page, month)}
                  >
                    {row.count ? (
                      <CircleAlert className="attention" />
                    ) : (
                      <CircleCheck className="green" />
                    )}
                    <span>
                      {row.label}
                      {row.optional && row.count > 0 && <small>Hinweis · kein Sperrgrund</small>}
                    </span>
                    <b>{row.count}</b>
                    {row.count > 0 && <ArrowRight />}
                  </button>
                ))}
                {seal ? (
                  <Proof key={seal.id} s={s} seal={seal} />
                ) : (
                  <>
                    <p>
                      {!info.inYear && !info.closed
                        ? 'Dieser Monat liegt vor Beginn des Geschäftsjahres.'
                        : !info.canClose && !info.closed
                          ? 'Klär zuerst die offenen Vorgänge in der Prüfliste.'
                          : info.closed
                            ? 'Die vorläufige Sperre kann der Inhaber wieder öffnen.'
                            : !info.entries
                              ? 'Dieser Monat hat noch keine Buchungen.'
                              : 'Eine vorläufige Sperre verhindert weitere Buchungen und Bankimporte.'}
                    </p>
                    <div className="tools">
                      {(info.closed ? owner : approve) && (
                        <Button
                          disabled={!info.closed && !info.canClose}
                          onClick={() =>
                            submit({ type: info.closed ? 'reopenMonth' : 'closeMonth', month })
                          }
                        >
                          {info.closed ? 'Wieder öffnen' : 'Vorläufig sperren'}
                        </Button>
                      )}
                      {owner && (
                        <Button
                          className="primary"
                          disabled={!info.canFinalize}
                          onClick={() => setPanel('seal')}
                        >
                          <LockKeyhole />
                          Festschreiben
                        </Button>
                      )}
                    </div>
                  </>
                )}
                {error && !panel && <p role="alert">{error}</p>}
                <div className="row export-row">
                  <div>
                    <b>Für die Steuerkanzlei</b>
                    <small>Monatsjournal · EXTF</small>
                  </div>
                  <Button disabled={!info.entries || !!info.invalid} onClick={() => setPanel('batch')}>
                    <FileDown />
                    DATEV-Export
                  </Button>
                </div>
              </section>
              <Year s={s} />
            </div>
          )}
        </>
      )}
      {panel === 'batch' && <Batch s={s} info={info} close={close} receipts={receipts} />}
      {panel === 'seal' && (
        <Panel title="Monat festschreiben" onClose={close}>
          <h3>
            {s.company} · {title}
          </h3>
          <strong>{money(info.turnover)}</strong>
          <p>
            {info.entries} {info.entries === 1 ? 'Buchung' : 'Buchungen'} · {info.missing} ohne Beleg
          </p>
          <p className="note">
            Die Festschreibung sperrt den Monat dauerhaft. Korrekturen sind nur als Gegenbuchung in
            einem offenen Zeitraum möglich. Belege lassen sich später ergänzen.
          </p>
          <p>
            Die Prüfsumme schützt die Journalfelder. Für eine unabhängige Kontrolle den Nachweis nach
            der Festschreibung separat speichern.
          </p>
          <label className="check">
            <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} />
            Ich habe den Monat geprüft und möchte ihn endgültig schließen.
          </label>
          {error && <p role="alert">{error}</p>}
          <Button
            disabled={!accepted}
            className="primary"
            onClick={() => submit({ type: 'finalizeMonth', month, confirm: true })}
          >
            Endgültig festschreiben
          </Button>
          <Button onClick={close}>Abbrechen</Button>
        </Panel>
      )}
    </div>
  )
}
