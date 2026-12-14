import { Rollover, type Transfer } from './rollover.tsx'
import { ArrowRight, CircleCheck, CircleDashed, FileDown } from 'lucide-react'
import { annualReview } from '../../packages/reporting/annual.ts'
import { Button, money, download } from '../../packages/ui/index.tsx'
import type { State } from '../../packages/core/schema.ts'
export function Annual({
  s,
  go,
  monthly,
  transfer,
}: {
  transfer?: Transfer
  s: State
  go: (page: string, month: number) => void
  monthly: (m?: number) => void
}) {
  const report = annualReview(s)
  const next = report.tasks.find((t) => t.count > 0)
  function review(t: (typeof report.tasks)[number]) {
    if (t.page !== 'Abschluss') go(t.page, 0)
    else
      monthly(
        t.label === 'Monate festschreiben'
          ? report.months.find((m) => m.entries && !m.hash)?.month
          : undefined
      )
  }
  return (
    <div className="closing-grid">
      <section>
        <div className="row">
          <h2>Jahresabschluss vorbereiten</h2>
          <span className="pill">
            {report.clear} von {report.tasks.length} ohne Hinweis
          </span>
        </div>
        <progress aria-label="Prüffortschritt" value={report.clear} max={report.tasks.length} />
        {next && (
          <div className="month-volume">
            <div>
              <small>Nächster Schritt</small>
              <h3>{next.label}</h3>
            </div>
            <Button className="primary" onClick={() => review(next)}>
              Öffnen <ArrowRight />
            </Button>
          </div>
        )}
        {report.tasks.map((t) => (
          <button className="listline" key={t.label} onClick={() => review(t)}>
            {t.count ? <CircleDashed /> : <CircleCheck className="green" />}
            <span>
              <b>{t.label}</b>
              <small>{t.detail}</small>
            </span>
            {!!t.count && <b>{t.count}</b>}
            <ArrowRight />
          </button>
        ))}
      </section>
      <div className="stack">
        <section>
          <h2>Geschäftsjahr {s.year}</h2>
          <small>Vorläufiges Ergebnis</small>
          <strong>{money(report.profit)}</strong>
          {Object.entries({
            Aktiva: report.assets,
            Passiva: report.liabilitiesAndEquity,
            'Offene Forderungen': report.receivables,
            'Offene Verbindlichkeiten': report.payables,
            'Geplante AfA': report.depreciation,
          }).map(([label, n]) => (
            <div className="listline" key={label}>
              <span>{label}</span>
              <b>{money(n)}</b>
            </div>
          ))}
        </section>
        {transfer && <Rollover s={s} transfer={transfer} />}
        <section>
          <h2>Prüfbericht</h2>
          <p>
            Enthält Aufgaben, Jahressummen und Monatsstände mit Prüfsummen. Offene Posten können über
            den Jahreswechsel bestehen bleiben. Der Bericht ist eine Arbeitshilfe und löst keine Buchung
            oder Übermittlung aus.
          </p>
          <Button
            onClick={() =>
              download(JSON.stringify(report, null, 2), 'Jahresprüfung-' + s.year + '.json')
            }
          >
            <FileDown />
            Prüfbericht herunterladen
          </Button>
        </section>
      </div>
    </div>
  )
}
