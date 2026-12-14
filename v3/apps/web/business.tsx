import { useState } from 'react'
import { Button, money } from '../../packages/ui/index.tsx'
import type { Action } from '../../packages/core/schema.ts'
import { ownerReport } from '../../packages/reporting/owner.ts'
import { errorText } from './letters.tsx'
import { Connections } from './connections.tsx'
import { Stats, number, type View, type Props } from './business-ui.tsx'
import { Income } from './income.tsx'
import { Purchasing } from './purchases.tsx'
import { Stock } from './stock.tsx'
import { Logbook } from './logbook.tsx'
import { Learn } from './learn.tsx'
const tabs = ['Überblick', 'EÜR', 'Lager', 'Einkauf', 'Fahrtenbuch', 'Lernvorschläge', 'Verbindungen']
export function Business(p: Props) {
  const [tab, pick] = useState(tabs[0]),
    [error, set] = useState('')
  const open = (v: string) => {
    pick(v)
    set('')
  }
  const props = {
    ...p,
    edit: ['owner', 'approve'].includes(p.actor.role),
    run: (a: Action) => {
      set('')
      p.save(a).catch((e) => set(errorText(e)))
    },
  }
  return (
    <div className="stack business">
      <div className="tools segments">
        {tabs.map((t) => (
          <Button key={t} aria-pressed={tab === t} onClick={() => open(t)}>
            {t}
          </Button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {tab === 'Überblick' ? (
        <Overview {...props} open={open} />
      ) : tab === 'EÜR' ? (
        <Income {...props} />
      ) : tab === 'Lager' ? (
        <Stock {...props} />
      ) : tab === 'Einkauf' ? (
        <Purchasing {...props} />
      ) : tab === 'Fahrtenbuch' ? (
        <Logbook {...props} />
      ) : tab === 'Lernvorschläge' ? (
        <Learn {...props} />
      ) : (
        <Connections {...props} />
      )}
    </div>
  )
}
function Overview({ s, open, go }: View & { open: (t: string) => void }) {
  const { k, jobs, indicators: i } = ownerReport(s)
  return (
    <>
      <section className="stack">
        <div className="row">
          <h2>Liquidität und Ergebnis</h2>
          <Button onClick={() => go('Finanzplanung')}>Zur Finanzplanung</Button>
        </div>
        <Stats
          data={{
            Bank: money(k.cash),
            'Nach offenen Posten': money(k.forecast),
            'Ergebnis laut GuV': money(k.profit),
            Umsatzrendite: i.marginPercent === null ? '–' : number(i.marginPercent) + ' %',
          }}
        />
        <div className="tools">
          <Button onClick={() => go('Bank')}>{k.unmatched} Umsätze zuordnen</Button>
          <Button onClick={() => open('Einkauf')}>{i.reorder} Artikel nachbestellen</Button>
          <Button onClick={() => open('EÜR')}>EÜR · {i.provisionalIncome.unresolved} prüfen</Button>
          <Button onClick={() => open('Fahrtenbuch')}>Reisekosten · {money(i.travelCost)}</Button>
        </div>
      </section>
      <section className="stack">
        <h2>Auftragsbestand und Rentabilität</h2>
        <Stats
          data={{
            'Bestand netto': money(i.backlog),
            'Offene Aufträge': i.active,
            'Angenommene Angebote': i.accepted,
            'Noch abzurechnen': money(i.unbilled),
          }}
        />
        <small>
          Der Bestand umfasst angenommene Angebote ohne Folgeauftrag und offene Aufträge zum höheren
          Wert aus Budget und Leistungen abzüglich freigegebener Rechnungen. Noch abzurechnen sind
          erfasste Leistungen ohne Rechnungsentwurf.
        </small>
        {jobs
          .sort((a, b) => b.report.unbilled - a.report.unbilled)
          .map(({ job: j, report: r }) => (
            <button className="block row" key={j.id} onClick={() => go('Aufträge', 0, j.id)}>
              <span>
                <b>
                  {j.number} · {j.title}
                </b>
                <small>
                  {j.customer} · {j.status}
                </small>
              </span>
              <span>
                {money(r.net)} netto<small>{money(r.unbilled)} offen zur Abrechnung</small>
              </span>
              <span>
                {r.margin === null ? r.missing + ' Kosten fehlen' : money(r.margin) + ' Marge'}
                <small>{r.percent === null ? '–' : number(r.percent) + ' %'}</small>
              </span>
            </button>
          ))}
        <Button onClick={() => go('Aufträge')}>Aufträge öffnen</Button>
      </section>
    </>
  )
}
