import type { State } from '../core/schema.ts'

export function fileClosing(s: State) {
  const book = s.yearFiles
  return book?.abschluesse.find((a) => a.id === book.connected) ?? s.original?.closing
}

// Connected journals cover one calendar year, possibly shortened at formation.
export function journalStart(s: State) {
  const closing = fileClosing(s)
  return closing?.art !== 'EROEFFNUNGSBILANZ' && closing?.gjVon
    ? String(closing.gjVon)
    : s.year + '-01-01'
}
export function journalDate(s: State, day: string) {
  return day.startsWith(s.year + '-') && day >= journalStart(s)
}
export function journalMonth(s: State, month: number) {
  return month >= Number(journalStart(s).slice(5, 7)) && month <= 12
}

export function fileFirm(s: State) {
  const book = s.yearFiles
  const id = book?.abschluesse.find((a) => a.id === book.connected)?.mandantId
  return book?.unternehmen.find((u) => u.mandantId === id) ?? s.original?.firm
}

// A connected Jahresakte can supply the setting before any native V3
// business action has been saved. Explicit V3 choices take precedence.
export function isSmallBusiness(s: State) {
  if (s.business) return s.business.small
  const flag = fileFirm(s)?.kleinunternehmer
  return flag === true || flag === 'ja'
}
