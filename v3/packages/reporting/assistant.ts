import { displayEntries } from '../documents/links.ts'
import { monthReview } from './month-review.ts'
import { z } from 'zod'
import { sum, today, type State } from '../core/schema.ts'
import { finder, missing } from '../accounting/index.ts'
import { monthStatus } from '../accounting/closing.ts'
import { period } from '../accounting/seal.ts'
import { open } from '../invoices/index.ts'
import { cashflow, dashboard } from './index.ts'
import { planning } from './plan.ts'

export const questions = {
  closing: [
    'Was fehlt für den Monatsabschluss?',
    'Kann ich den Monat abschließen?',
    'Abschluss prüfen',
    'Monat festschreiben',
    'Monat sperren',
  ],
  proof: [
    'Welche Belege fehlen?',
    'Wo fehlen Nachweise?',
    'Buchungen ohne Beleg',
    'Fehlende Rechnungsbelege',
  ],
  invoices: [
    'Wer schuldet uns Geld?',
    'Welche Rechnungen sind überfällig?',
    'Offene Posten und Forderungen',
    'Was müssen wir noch bezahlen?',
    'Verbindlichkeiten',
    'Unbezahlte Rechnungen',
  ],
  bank: [
    'Welche Bankumsätze sind offen?',
    'Bankabgleich',
    'Zahlungen zuordnen',
    'Bankumsätze ohne Zuordnung',
    'Bank prüfen',
  ],
  flow: [
    'Wie viel haben wir ausgegeben?',
    'Was kam rein?',
    'Wie ist der Zahlungsfluss?',
    'Einnahmen und Ausgaben',
    'Geldeingänge und Ausgänge',
    'Cashflow',
  ],
  plan: [
    'Wie entwickelt sich unsere Liquidität?',
    'Wie lange reicht das Geld?',
    'Wie sieht die Finanzplanung aus?',
    'Prognose der nächsten Monate',
    'Liquiditätsvorschau',
  ],
  result: [
    'Wie hoch ist der Umsatz?',
    'Wie hoch ist der Gewinn?',
    'Umsatz und Ergebnis',
    'Wie viel Geld ist auf dem Konto?',
    'Wie ist der Kontostand?',
    'Wie steht die Firma da?',
    'Kontostand und Bankguthaben',
    'Jahresergebnis und Verlust',
  ],
}
type Topic = keyof typeof questions
export const askSchema = z.strictObject({
  question: z.string().trim().min(1).max(400),
  month: z.int().min(1).max(12).optional(),
})
const months =
  'januar februar märz april mai juni juli august september oktober november dezember'.split(' ')
const normalize = (q: string) =>
  q
    .toLowerCase()
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replaceAll('ß', 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const stop = new Set(
  'mit von zur fuer wir ich wie viel welche welcher was das auf ist die der den dem haben sind sich unsere uns noch jetzt und bitte zeige mir einen einer im'.split(
    ' '
  )
)
const monthByWord = new Map<string, number>()
months.forEach((name, i) => {
  for (const word of [name, name.slice(0, 3)]) monthByWord.set(normalize(word), i + 1)
})
for (const word of ['maerz', 'mrz', 'maer', 'mar', 'marz']) monthByWord.set(word, 3)
monthByWord.set('sept', 9)
export function questionPeriod(q: string) {
  const words = normalize(q).split(' ')
  const explicit = words.flatMap((word) => monthByWord.get(word) ?? [])
  const years: number[] = []
  for (const match of q.matchAll(/\b(?:(\d{1,2})[./-](\d{4})|(\d{4})[-/.](\d{1,2}))\b/g)) {
    explicit.push(Number(match[1] ?? match[4]))
    years.push(Number(match[2] ?? match[3]))
  }
  // Short forms such as 03/26 name a month in a two-digit year, never a day.
  for (const match of q.matchAll(/(?<![\d./-])(\d{1,2})[./-](\d{2})(?![\d./-])/g)) {
    explicit.push(Number(match[1]))
    years.push(2000 + Number(match[2]))
  }
  return { words, explicit: [...new Set(explicit)], years: [...new Set(years)] }
}
// Periods that a single month or the whole year cannot answer correctly.
const unsupportedPeriod =
  /\b(?:q[1-4]|h[12]|hj[12]?|quartal\w*|halbjahr\w*|\w*halbjahr\w*|vorjahr\w*|letzte[nrs]? monat|vormonat\w*|letztes jahr|gestern|vorgestern|morgen|uebermorgen|\w*woche\w*|kw\d*|tag|tage|tagen|tages\w*|\w*tagen?)\b/
// Range or exclusion words change the meaning of a named month.
const rangeWords = new Set(
  'bis seit ab ohne ausser ausgenommen exklusive vor nach zwischen kumuliert kumulativ bisher inklusive einschliesslich ausschliesslich'.split(
    ' '
  )
)
function requestedMetrics(words: string[]) {
  const revenue = words.some((w) =>
    /^(?:umsatz|umsaetze|monatsumsatz|jahresumsatz|umsatzerloese|nettoumsatz)$/.test(w)
  )
  const profit = words.some((w) => /^(?:gewinn|verlust|ergebnis|jahresergebnis|monatsgewinn)$/.test(w))
  const cash = words.some((w) => /^(?:bankbestand|kontostand|bankguthaben)$/.test(w))
  return { revenue, profit, cash, count: Number(revenue) + Number(profit) + Number(cash) }
}
// Nearest labelled example on character trigrams. Keep the vocabulary independent of customer data.
function features(text: string) {
  const parts = normalize(text)
    .split(' ')
    .filter((x) => x.length > 2 && !stop.has(x))
  return new Set(
    parts.flatMap((w) => Array.from({ length: w.length }, (_, i) => (' ' + w + ' ').slice(i, i + 3)))
  )
}
const examples = (Object.keys(questions) as Topic[]).flatMap((topic) =>
  questions[topic].map((q) => ({ topic, vector: features(q) }))
)
export function classify(question: string) {
  const vector = features(question)
  const scores = new Map<Topic, number>()
  for (const e of examples) {
    let overlap = 0
    for (const word of e.vector) if (vector.has(word)) overlap++
    const score = overlap / Math.sqrt(vector.size * e.vector.size || 1)
    scores.set(e.topic, Math.max(score, scores.get(e.topic) ?? 0))
  }
  const [best, second] = [...scores].sort((a, b) => b[1] - a[1])
  return best[1] >= 0.37 && best[1] - second[1] > 0.045 ? best[0] : undefined
}
export function answer(s: State, question: string, chosen?: number) {
  const opts = askSchema.parse({ question, month: chosen })
  const { words, explicit: named, years } = questionPeriod(opts.question)
  const metrics = requestedMetrics(words)
  const month = named[0] ?? opts.month ?? (s.year === +today().slice(0, 4) ? +today().slice(5, 7) : 12)
  const topic =
    metrics.count && !words.includes('bankabgleich')
      ? 'result'
      : classify(words.filter((word) => !monthByWord.has(word) && !/^\d+$/.test(word)).join(' '))
  const context = { year: s.year, revision: s.revision }
  const unknown = (note: string) => ({ ...context, topic: 'unknown' as const, note })
  if (
    words.some((x) => /^(?:19|20|21)\d{2}$/.test(x) && +x !== s.year) ||
    years.some((y) => y !== s.year)
  )
    return unknown('Öffne zuerst das gewünschte Geschäftsjahr unter Firmen.')
  if (
    named.length > 1 ||
    unsupportedPeriod.test(words.join(' ')) ||
    (named.length > 0 && words.some((w) => rangeWords.has(w))) ||
    /\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b|\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}\.\d{1,2}\.(?!\d)/.test(
      opts.question
    )
  )
    return unknown(
      'Ich werte nur einen einzelnen Monat oder das ganze Geschäftsjahr aus. Bitte frage einen Monat nach dem anderen ab.'
    )
  if (
    words.some((w) =>
      /^(?:\w*steuer\w*|finanzamt|mwst|kst|gewst|vorsteuer|ustva|abgaben|steuerlast)$/.test(w)
    ) &&
    !words.some((w) => /^(?:umsatzsteuer|ust)/.test(w))
  )
    return unknown(
      'Steuerzahlungen und Steuerschulden werte ich hier nicht aus. Bitte die Steuerauswertungen und die UStVA prüfen.'
    )
  if (named.some((n) => n < 1 || n > 12))
    return unknown('Bitte gib einen gültigen Monat zwischen 01 und 12 an.')
  if (
    words.some((w) => /^(?:umsatzsteuer|ust|umsatzrendite|bruttoumsatz|umsatzwachstum)/.test(w)) ||
    (metrics.revenue &&
      words.some((w) =>
        [
          'kunden',
          'kunde',
          'kundin',
          'brutto',
          'lieferant',
          'artikel',
          'produkt',
          'umsatzrendite',
        ].includes(w)
      ))
  )
    return unknown(
      'Ich kann den gebuchten Umsatz der gesamten Firma für einen Monat oder ein Geschäftsjahr auswerten.'
    )
  if (!topic)
    return unknown(
      'Ich kann die Frage keinem Bereich sicher zuordnen. Wähle eine Beispielfrage oder formuliere sie genauer.'
    )
  const selectedMonth = words.some((w) => ['monat', 'monatsumsatz', 'monatsgewinn'].includes(w))
  const monthly =
    ['closing', 'bank', 'proof', 'flow'].includes(topic) ||
    (topic === 'result' && (named.length === 1 || selectedMonth))
  if (named.length && !monthly)
    return unknown(
      'Diese Auswertung ist nur für den gesamten Arbeitsbereich verfügbar. Bitte frage ohne Monatsnamen.'
    )
  const scope = monthly ? period(s.year, month) : 'Geschäftsjahr ' + s.year
  type Fact = { label: string; value: number; unit: 'EUR-Cent' | 'Anzahl' }
  const amount = (label: string, value: number): Fact => ({ label, value, unit: 'EUR-Cent' })
  const count = (label: string, value: number): Fact => ({ label, value, unit: 'Anzahl' })
  function result(
    title: string,
    note: string,
    source: string,
    page: string,
    facts: Fact[],
    rows: { text: string; date: string; cents: number }[] = []
  ) {
    return {
      ...context,
      topic: topic!,
      title,
      note,
      source,
      page,
      scope,
      month: monthly ? month : undefined,
      facts,
      rows: rows.slice(0, 5),
    }
  }
  switch (topic) {
    case 'result': {
      if (metrics.count === 1) {
        const label = monthly
          ? new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(
              new Date(s.year, month - 1, 1)
            )
          : String(s.year)
        const entries = !monthly
          ? s.entries
          : s.entries.filter((e) =>
              metrics.cash ? e.date.slice(0, 7) <= scope : e.date.startsWith(scope)
            )
        const k = dashboard({ ...s, entries, invoices: [] })
        const metric = metrics.revenue ? 'Umsatz' : metrics.profit ? 'Ergebnis' : 'Bankbestand'
        const value = metrics.revenue ? k.revenue : metrics.profit ? k.profit : k.cash
        const lookup = finder(s)
        const hasRevenue = entries.some((e) =>
          [e.credit, e.debit].some((n) => lookup(n)?.kat === 'umsatz')
        )
        return result(
          metric + ' · ' + label,
          metrics.revenue
            ? hasRevenue
              ? 'Summe der gebuchten Erlöse nach Abzug von Gegenbuchungen.'
              : 'Für diesen Zeitraum sind keine Erlöse auf Umsatzkonten gebucht.'
            : metrics.profit
              ? 'Vorläufiges Ergebnis aus den gebuchten Erträgen und Aufwendungen.'
              : monthly
                ? 'Bankbestand bis zum Monatsende.'
                : 'Bankbestand aus allen Buchungen im Geschäftsjahr.',
          metrics.revenue
            ? 'Journal · Umsatzkonten'
            : metrics.cash
              ? 'Journal · Bankkonten'
              : 'Journal · GuV',
          monthly ? 'Journal' : 'Auswertungen',
          [amount(metric, value)]
        )
      }
      if (monthly) {
        const end = period(s.year, month)
        const entries = s.entries.filter((e) => e.date.startsWith(end))
        const k = dashboard({ ...s, entries, invoices: [] })
        const cash = dashboard({
          ...s,
          entries: s.entries.filter((e) => e.date.slice(0, 7) <= end),
          invoices: [],
        }).cash
        return result(
          'Finanzlage',
          'Bankbestand bis Monatsende sowie Umsatz und vorläufiges Ergebnis im gewählten Monat.',
          'Journal · Bankkonten und GuV',
          'Journal',
          [
            amount('Bank zum Monatsende', cash),
            amount('Umsatz', k.revenue),
            amount('Ergebnis', k.profit),
          ]
        )
      }
      const k = dashboard(s)
      return result(
        'Finanzlage',
        'Der Bankbestand und das vorläufige Ergebnis beziehen sich auf alle gebuchten Vorgänge im Geschäftsjahr.',
        'Journal · Bankkonten und GuV',
        'Auswertungen',
        [amount('Bankbestand', k.cash), amount('Umsatz', k.revenue), amount('Ergebnis', k.profit)]
      )
    }
    case 'flow': {
      const r = cashflow(s)[month - 1]
      return result(
        'Zahlungsfluss',
        r.incoming < r.outgoing
          ? 'Die Ausgänge übersteigen die Eingänge.'
          : 'Die Eingänge decken die Ausgänge.',
        'Bankkonten ohne Eröffnung und Stornopaare',
        'Journal',
        [
          amount('Eingänge', r.incoming),
          amount('Ausgänge', r.outgoing),
          amount('Saldo', r.incoming - r.outgoing),
        ]
      )
    }
    case 'plan': {
      const rows = planning(s, s.year === +today().slice(0, 4) ? today() : s.year + '-12-31')
      const worst = rows.reduce((a, b) => (a.balance <= b.balance ? a : b))
      return result(
        'Sechsmonatsplanung',
        'Der niedrigste geschätzte Bestand liegt im ' +
          new Date(worst.month + '-01T12:00:00').toLocaleString('de-DE', {
            month: 'long',
            year: 'numeric',
          }) +
          '. ' +
          (worst.balance < 0
            ? 'Prüfe die Deckung der geplanten Ausgaben.'
            : 'Überprüfe mögliche Doppelzählungen bei Verträgen.'),
        'Bank, offene Rechnungen und monatliche Verträge',
        'Auswertungen',
        rows.map((x) => amount(x.month, x.balance))
      )
    }
    case 'invoices': {
      const items = open(s),
        due = items.filter((i) => i.overdue)
      const total = (direction: string) =>
        sum(items.filter((i) => i.direction === direction).map((i) => i.outstanding))
      return result(
        'Offene Rechnungen',
        'Restbeträge nach Teilzahlungen. ' +
          (due.length
            ? 'Prüfe zuerst die überfälligen Posten.'
            : 'Aktuell ist kein offener Posten überfällig.'),
        'Rechnungen · Stand ' + today(),
        'Rechnungen',
        [
          amount('Forderungen', total('out')),
          amount('Verbindlichkeiten', total('in')),
          count('Überfällig', due.length),
        ],
        items
          .sort((a, b) => a.due.localeCompare(b.due))
          .map((i) => ({
            date: i.due,
            text: i.customer + ' · ' + (i.direction === 'out' ? 'Forderung' : 'Verbindlichkeit'),
            cents: i.outstanding,
          }))
      )
    }
    case 'bank': {
      const rows = s.bank.filter((r) => !r.entry && r.date.startsWith(period(s.year, month)))
      return result(
        'Bankabgleich',
        rows.length
          ? 'Prüfe mögliche Zuordnungen und bereits angelegte Entwürfe.'
          : 'Keine offenen Bankumsätze für diesen Monat.',
        'Importierte Bankumsätze',
        'Bank',
        [
          count('Offen', rows.length),
          amount('Eingänge', sum(rows.filter((r) => r.incoming).map((r) => r.cents))),
          amount('Ausgänge', sum(rows.filter((r) => !r.incoming).map((r) => r.cents))),
        ],
        rows.map((r) => ({ text: r.text, date: r.date, cents: r.incoming ? r.cents : -r.cents }))
      )
    }
    case 'proof': {
      const info = monthStatus(s, month)
      return result(
        'Belegprüfung',
        info.missing
          ? 'Öffne die betroffenen Buchungen und ergänze die Nachweise.'
          : 'Keine Buchung ohne Nachweis gefunden.',
        'Monatsjournal · Belegverknüpfungen',
        'Fehlende Belege',
        [count('Ohne Beleg', info.missing), count('Buchungen', info.entries)],
        displayEntries(s)
          .filter((e) => missing(e) && e.date.startsWith(scope))
          .map((e) => ({ text: e.text, date: e.date, cents: e.cents }))
      )
    }
    case 'closing': {
      const x = monthReview(s, month)
      return result(
        x.title,
        x.note,
        'Monatsprüfung · Journal, Bank, Belege und Posteingang',
        'Abschluss',
        x.facts
      )
    }
  }
}
