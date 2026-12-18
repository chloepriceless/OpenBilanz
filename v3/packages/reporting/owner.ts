import { isSmallBusiness } from '../accounting/company.ts'
import { sum, type State } from '../core/schema.ts'
import { dashboard } from './index.ts'
import { incomeReport, inventory, trips } from './business.ts'
import { jobReport, completed } from '../invoices/jobs.ts'
import { totals } from '../invoices/ledger.ts'
import { quoteInfo } from '../invoices/sales.ts'

export function ownerReport(s: State) {
  const k = dashboard(s),
    jobs = s.jobs.map((job) => ({ job, report: jobReport(s, job), done: completed(s, job) }))
  const active = jobs.filter((j) => !j.done)
  const accepted = s.quotes.filter((q) => quoteInfo(s, q).status === 'Angenommen')
  const backlog =
    sum(
      active.map(({ job, report }) =>
        Math.max(0, Math.max(job.budget ?? 0, report.net) - report.billed)
      )
    ) + sum(accepted.map((q) => totals(q.lines)?.net ?? 0))
  const result = incomeReport(s),
    stock = inventory(s)
  return {
    k,
    jobs,
    indicators: {
      marginPercent: k.revenue > 0 ? Math.round((k.profit / k.revenue) * 1000) / 10 : null,
      backlog,
      active: active.length,
      accepted: accepted.length,
      unbilled: sum(jobs.map((j) => j.report.unbilled)),
      provisionalIncome: {
        income: result.income,
        expenses: result.expenses,
        net: result.net,
        unresolved: result.open,
      },
      smallBusiness: isSmallBusiness(s),
      reorder: stock.filter((x) => x.reorder > 0).length,
      travelCost: sum(trips(s).map((d) => d.cost)),
    },
  }
}
