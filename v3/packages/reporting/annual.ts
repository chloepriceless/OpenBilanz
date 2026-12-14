import { assetRegister, acquisitions } from '../accounting/assets.ts'
import { balance } from '../accounting/index.ts'
import { monthStatus } from '../accounting/closing.ts'
import { open } from '../invoices/index.ts'
import { sum, type State } from '../core/schema.ts'
import { comparison } from '../database/migration.ts'
export function annualReview(s: State) {
  const b = balance(s),
    diff = comparison(s)
  const months = Array.from({ length: 12 }, (_, i) => monthStatus(s, i + 1))
  const assets = assetRegister(s)
  const invoices = open(s)
  const outstanding = (direction: string) =>
    sum(invoices.filter((i) => i.direction === direction).map((i) => i.outstanding))
  const tasks = [
    {
      label: 'Journal und Konten prüfen',
      page: 'Journal',
      count: sum(months.map((m) => m.invalid)) + Number(!s.entries.length),
      detail: !s.entries.length ? 'Noch keine Buchungen' : s.entries.length + ' Buchungen',
    },
    {
      label: 'Bankumsätze zuordnen',
      page: 'Bank',
      count: s.bank.filter((r) => !r.entry).length,
      detail: 'Offene Umsätze',
    },
    {
      label: 'Entwürfe prüfen',
      page: 'Posteingang',
      count: s.drafts.length,
      detail: 'Noch nicht freigegeben',
    },
    {
      label: 'Belege ergänzen',
      page: 'Fehlende Belege',
      count: sum(months.map((m) => m.missing)),
      detail: 'Buchungen ohne Beleg',
    },
    {
      label: 'Offene Posten prüfen',
      page: 'Rechnungen',
      count: invoices.length,
      detail: 'Davon überfällig · ' + invoices.filter((i) => i.overdue).length,
    },
    {
      label: 'Anlagen und Abschreibungen',
      page: 'Anlagen',
      count: acquisitions(s).length + assets.filter((a) => a.booking.cents && !a.posted).length,
      detail: 'Ungeprüfte Zugänge oder ausstehende AfA',
    },
    {
      label: 'Monate festschreiben',
      page: 'Abschluss',
      count: months.filter((m) => m.entries && !m.hash).length,
      detail: 'Monate mit Buchungen ohne Festschreibung',
    },
    {
      label: 'Bilanz abstimmen',
      page: 'Abschluss',
      count: Number(!b.bilanz.ausgeglichen) + Number(!!diff && !diff.equal),
      detail:
        diff && !diff.equal ? 'Abweichung zum importierten Stand' : 'Aktiva und Passiva vergleichen',
    },
  ]
  return {
    company: s.company,
    year: s.year,
    revision: s.revision,
    tasks,
    clear: tasks.filter((t) => !t.count).length,
    receivables: outstanding('out'),
    payables: outstanding('in'),
    depreciation: sum(assets.map((a) => a.booking.cents)),
    assets: Math.round(b.bilanz.summeAktiva * 100),
    liabilitiesAndEquity: Math.round(b.bilanz.summePassiva * 100),
    profit: Math.round(b.guv.jahresergebnis * 100),
    months,
  }
}
