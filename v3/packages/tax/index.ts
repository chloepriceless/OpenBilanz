import { fileClosing, isSmallBusiness, journalStart } from '../accounting/company.ts'
import legacy from '../fachlogik/index.cjs'
import { balance, fileFirm } from '../accounting/index.ts'
import { today, type State } from '../core/schema.ts'
import { periods, vatReturn } from './ustva.ts'
export function estimateBlock(s: State) {
  if (s.profile === 'solo') return 'Keine persönliche Steuerberechnung für Einzelunternehmen.'
  return legacy.tax.sperrgrund(
    { gjBis: s.year + '-12-31', steuer: fileClosing(s)?.steuer },
    fileFirm(s)
  )
}
export function estimate(s: State) {
  if (estimateBlock(s)) return null
  const { closing, guv } = balance(s)
  return legacy.tax.berechne({ ...closing, steuer: fileClosing(s)?.steuer }, guv)
}
export function deadlines(s: State, day = today()) {
  if (s.profile === 'solo') return []
  const firm = fileFirm(s) ?? {}
  const list = legacy.dates.naechsteFristen(
    { rechtsform: 'GmbH', ...firm, kleinunternehmer: isSmallBusiness(s) },
    [
      {
        ...balance(s).closing,
        ...fileClosing(s),
        id: 'current',
        bezeichnung: String(s.year),
        buchungen: s.entries.map((e) => ({ datum: e.date, soll: e.debit, haben: e.credit })),
      },
    ],
    day
  )
  return withVatDates(s, list, day)
}

type DateList = ReturnType<typeof legacy.dates.naechsteFristen>
export function withVatDates(s: State | undefined, list: DateList, day = today()) {
  if (!s || (!s.business?.vat && !s.business?.filings?.length))
    return list.map((f) =>
      f.art === 'ustva'
        ? { ...f, titel: f.titel + ' (Monatsannahme, Zeitraum und Fristverlängerung prüfen)' }
        : f
    )
  const filed = new Set((s.business.filings ?? []).map((f) => f.period))
  const result = list.filter((f) => f.art !== 'ustva')
  for (const p of periods(s)) {
    if (filed.has(p.key) || p.to < journalStart(s)) continue
    const r = vatReturn(s, p.key)
    if (!r.required || !r.deadline) continue
    const days = Math.round((Date.parse(r.deadline.date) - Date.parse(day)) / 86400000)
    const past = days < 0
    result.push({
      titel:
        'UStVA für ' +
        p.label +
        (r.settings.small ? ' (§ 13b-/Erwerbsteuer trotz Kleinunternehmerregelung)' : '') +
        (past ? ' · Abgabe nicht erfasst, Status prüfen' : ''),
      frist: r.deadline.date,
      restTage: days,
      ampel: past ? 'rot' : days <= 30 ? 'gelb' : 'gruen',
      paragraph: r.deadline.paragraph,
      art: past ? 'ustva-pruefen' : 'ustva',
      sprung: null,
      uebermittlung: legacy.dates.uebermittlungFuer('ustva'),
    })
    if (!past) break
  }
  return result.sort((a, b) => a.frist.localeCompare(b.frist))
}
