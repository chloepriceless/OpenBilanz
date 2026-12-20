import { bankAccount } from '../../packages/accounting/split.ts'
import { planning } from '../../packages/reporting/plan.ts'
import { today, sum } from '../../packages/core/schema.ts'
import { open } from '../../packages/invoices/index.ts'
import type { Layout } from './dashboard-settings.tsx'
import { months } from './months.ts'
import { workload } from '../../packages/reporting/tasks.ts'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Landmark,
  ChartSpline,
  Wallet,
  Inbox,
  Paperclip,
  ReceiptText,
  ArrowRightLeft,
  ChevronRight,
  Clock3,
} from 'lucide-react'
import { lazy, Suspense } from 'react'
import { dashboard } from '../../packages/reporting/index.ts'
import { deadlines } from '../../packages/tax/index.ts'
import { day, money, Jump } from '../../packages/ui/index.tsx'
import type { State, Entry } from '../../packages/core/schema.ts'
const Chart = lazy(() => import('./chart.tsx'))
export function Dashboard({
  s,
  go,
  choose,
  details,
  layout,
}: {
  s: State
  go: (page: string) => void
  choose: (m: number) => void
  details: (e: Entry) => void
  layout: Layout
}) {
  const { widgets } = layout
  const k = dashboard(s),
    recent = s.entries
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5)
  const unpaid = open(s)
  const outstanding = (direction: 'in' | 'out') =>
    sum(unpaid.filter((r) => r.direction === direction).map((r) => r.outstanding))
  const cards = [
    {
      label: 'Bankguthaben',
      hint: 'Bankkonten · 1800 bis 1850',
      amount: k.cash,
      icon: Landmark,
      page: 'Bank',
    },
    {
      label: 'Umsatzerlöse',
      hint: 'Geschäftsjahr ' + s.year,
      amount: k.revenue,
      icon: ChartSpline,
      page: 'Auswertungen',
    },
    {
      label: 'Jahresergebnis',
      hint: 'Vorläufig · aus dem Journal',
      amount: k.profit,
      icon: Wallet,
      page: 'Abschluss',
    },

    {
      label: 'Forderungen',
      hint: 'Offene Ausgangsrechnungen',
      amount: outstanding('out'),
      icon: ArrowDownLeft,
      page: 'Rechnungen',
    },
    {
      label: 'Verbindlichkeiten',
      hint: 'Offene Eingangsrechnungen',
      amount: outstanding('in'),
      icon: ArrowUpRight,
      page: 'Rechnungen',
    },
    {
      label: 'Nach Zahlungsausgleich',
      hint: 'Bank inkl. offener Rechnungen',
      amount: k.forecast,
      icon: Wallet,
      page: 'Rechnungen',
    },
  ]
  const jobs = workload(s)
  const tasks = [
    ...(jobs.personal.length
      ? [
          {
            icon: Clock3,
            n: jobs.personal.length,
            h: 'Eigene Aufgaben',
            page: 'Aufgaben',
            tone: 'green',
          },
        ]
      : []),
    ...jobs.work
      .filter((t) => ['Automationen', 'Angebote'].includes(t.page) && t.count)
      .map((t) => ({ icon: Clock3, n: t.count, h: t.label, page: t.page, tone: 'blue' })),
    { icon: Inbox, n: s.drafts.length, h: 'Entwürfe prüfen', page: 'Posteingang', tone: 'green' },
    { icon: ArrowRightLeft, n: k.unmatched, h: 'Bankumsätze zuordnen', page: 'Bank', tone: 'blue' },
    { icon: Paperclip, n: k.missing, h: 'Belege ergänzen', page: 'Fehlende Belege', tone: 'amber' },
    { icon: ReceiptText, n: k.overdue, h: 'Überfällige Posten', page: 'Rechnungen', tone: 'rose' },
  ]
  return (
    <>
      {s.previous && (
        <p className="note">
          Eröffnet aus {s.previous.year} · Stand {s.previous.revision}. Spätere Änderungen im Vorjahr
          werden nicht übernommen. Nach Korrekturen die Salden mit einer aktuellen Vorjahressicherung
          abgleichen.
        </p>
      )}
      <div className="metrics">
        {layout.metrics
          .map((name) => cards.find((c) => c.label === name)!)
          .map((v, i) => (
            <button className={'metric card m' + i} key={v.label} onClick={() => go(v.page)}>
              <div className="row">
                <span className="flex items-center gap-2">
                  <v.icon />
                  {v.label}
                </span>
                <ArrowUpRight />
              </div>
              <strong>{money(v.amount)}</strong>
              <small>{v.hint}</small>
            </button>
          ))}
      </div>
      <div
        className={
          'dashboard ' +
          (!widgets.some((w) => ['Verlauf', 'Journal', 'Liquidität'].includes(w)) ||
          !widgets.some((w) => ['Aufgaben', 'Termine'].includes(w))
            ? 'single'
            : '')
        }
      >
        <div className="stack">
          {widgets.includes('Verlauf') && (
            <section>
              <div className="row">
                <h2>Zahlungsfluss</h2>
                <span className="badge">{s.year} · EUR</span>
              </div>
              <div className="legend">
                <span>Eingänge</span>
                <span>Ausgänge</span>
              </div>
              <Suspense fallback={<p>Verlauf wird geladen …</p>}>
                <Chart s={s} choose={choose} />
              </Suspense>
            </section>
          )}
          {widgets.includes('Liquidität') && <Projection s={s} more={() => go('Finanzplanung')} />}
          {widgets.includes('Journal') && (
            <section>
              <div className="row">
                <h2>Letzte Buchungen</h2>
                <Jump text="Alle anzeigen" onClick={() => go('Journal')} />
              </div>
              {recent.map((e) => (
                <button key={e.id} className="listline" onClick={() => details(e)}>
                  <span className={'ico ' + (bankAccount(e.debit) ? 'green' : 'blue')}>
                    {bankAccount(e.debit) ? <ArrowDownLeft /> : <ArrowUpRight />}
                  </span>
                  <span>
                    <b>{e.text}</b>
                    <small>
                      {day(e.date)} · {e.debit} an {e.credit}
                    </small>
                  </span>
                  <b>{money(e.cents)}</b>
                </button>
              ))}
              {!recent.length && <p>Noch keine Buchungen.</p>}
            </section>
          )}
        </div>
        <div className="stack">
          {widgets.includes('Aufgaben') && (
            <section>
              <div className="row">
                <h2>Zu erledigen</h2>
                <span className="pill">{tasks.reduce((a, t) => a + t.n, 0)}</span>
              </div>
              {tasks.map((t) => (
                <button className="listline" key={t.page} onClick={() => go(t.page)}>
                  <span className={'ico ' + t.tone}>
                    <t.icon />
                  </span>
                  <b>{t.h}</b>
                  <span>{t.n}</span>
                  <ChevronRight />
                </button>
              ))}
              <Jump text="Alle Aufgaben" onClick={() => go('Aufgaben')} />
            </section>
          )}
          {widgets.includes('Termine') && (
            <section>
              <div className="row">
                <h2>Nächste Termine</h2>
                <Clock3 />
              </div>
              {s.profile === 'solo' && (
                <small>
                  Automatische Steuerfristen sind für Einzelunternehmen deaktiviert. Eigene Termine
                  unter Aufgaben anlegen.
                </small>
              )}
              {deadlines(s)
                .slice(0, 3)
                .map((d, i) => (
                  <button className="listline" key={i} onClick={() => go('Abschluss')}>
                    <span className="datebox">
                      {d.frist.slice(8)}
                      <small>
                        {new Date(d.frist + 'T12:00:00').toLocaleString('de-DE', { month: 'short' })}
                      </small>
                    </span>
                    <span>
                      <b>{d.titel}</b>
                      <small>{day(d.frist)}</small>
                    </span>
                  </button>
                ))}
              <p>Orientierungswerte ohne Erledigungsstatus.</p>
            </section>
          )}
        </div>
      </div>
    </>
  )
}

function Projection({ s, more }: { s: State; more: () => void }) {
  const rows = planning(s, today().startsWith(String(s.year)) ? today() : s.year + '-12-31')
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.balance)))
  return (
    <section>
      <div className="row">
        <h2>Liquiditätsvorschau</h2>
        <Jump text="Zur Planung" onClick={more} />
      </div>
      <p>Geschätzter Bankbestand mit offenen Rechnungen und monatlichen Verträgen.</p>
      {rows.map((r) => (
        <div key={r.month} className="projection">
          <span>
            {months[Number(r.month.slice(5)) - 1]} {r.month.slice(0, 4)}
          </span>
          <span>
            <i
              className={r.balance < 0 ? 'negative' : ''}
              style={{ width: (100 * Math.abs(r.balance)) / max + '%' }}
            />
          </span>
          <b>{money(r.balance)}</b>
        </div>
      ))}
    </section>
  )
}
