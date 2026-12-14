import { Sparkles, ArrowRight } from 'lucide-react'
import type { State } from '../../packages/core/schema.ts'
import { monthReview, closingQuestion } from '../../packages/reporting/month-review.ts'
import { day, money, Button } from '../../packages/ui/index.tsx'
import type { Client } from '../../packages/sdk/index.ts'
import { Explanation } from './assistant.tsx'

export function MonthAnalysis({
  s,
  month,
  go,
  client,
  model,
}: {
  s: State
  month: number
  go: (page: string, month: number) => void
  client?: Client
  model?: string
}) {
  const report = monthReview(s, month)
  const { tasks, duplicates, change, prior } = report
  const entries = new Map(s.entries.map((e) => [e.id, e]))
  return (
    <section className="month-analysis stack">
      <div className="row">
        <h2>
          <Sparkles /> Monatsanalyse
        </h2>
        <small>Lokal berechnet · {report.scope}</small>
      </div>
      <div className="analysis-grid">
        <div>
          <p>{report.note}</p>
          {tasks[0] && (
            <Button className="primary" onClick={() => go(tasks[0].page, month)}>
              {tasks[0].action}
              <ArrowRight />
            </Button>
          )}
        </div>
        <div>
          <small>Nettozahlungsfluss · Bank 1800</small>
          <strong>{money(change)}</strong>
          <small>
            {prior === undefined
              ? 'Kein Vormonat im Geschäftsjahr'
              : (change > prior ? '+' : '') + money(change - prior) + ' gegenüber dem Vormonat'}
          </small>
        </div>
      </div>
      <div className="analysis-links">
        {[
          { title: 'Banktreffer im Journal', count: report.direct, page: 'Bank' },
          { title: 'Bankentwürfe mit Beleg möglich', count: report.ready, page: 'Bank' },
          { title: 'Belegtreffer im Journal', count: report.receipts, page: 'Belege' },
        ].map((x) => (
          <button key={x.title} disabled={!x.count} onClick={() => go(x.page, month)}>
            <b>{x.count}</b>
            {x.title}
            {!!x.count && <ArrowRight />}
          </button>
        ))}
      </div>
      {!!duplicates.length && (
        <details>
          <summary>
            Mögliche Doppelbuchungen · {duplicates.length}{' '}
            {duplicates.length === 1 ? 'Gruppe' : 'Gruppen'}
          </summary>
          <p>
            Datum, Betrag, Konten und Buchungstext stimmen überein. Das kann beabsichtigt sein. Der
            Hinweis blockiert den Abschluss nicht.
          </p>
          {duplicates.map((ids) => {
            const e = entries.get(ids[0])!
            return (
              <div className="listline" key={e.id}>
                <span>
                  {e.text}
                  <small>
                    {day(e.date)} · Soll {e.debit} an Haben {e.credit}
                  </small>
                </span>
                <b>
                  {ids.length} × {money(e.cents)}
                </b>
              </div>
            )
          })}
          <Button onClick={() => go('Journal', month)}>Im Monatsjournal prüfen</Button>
        </details>
      )}
      {client && model && (
        <Explanation
          s={s}
          request={{ question: closingQuestion, month }}
          report={report}
          client={client}
          model={model}
        />
      )}
    </section>
  )
}
