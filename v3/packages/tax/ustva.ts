// Umsatzsteuer-Voranmeldung aus dem V3-Journal. Die Kennzahlen rechnet die gemeinsame
// Fachlogik (fachlogik/ustva.js); hier stehen Zeitraum, Einstellungen, Frist und die
// Prüfungen, die das V3-Journal braucht. Kein ELSTER-Versand.
import { sourceRow, journalEntries } from '../accounting/seal.ts'
import { isSmallBusiness, journalStart } from '../accounting/company.ts'
import { fileFirm, ownAccounts } from '../accounting/index.ts'
import legacy from '../fachlogik/index.cjs'
import { check, isVatBase, fitsVatField, type State, type Entry } from '../core/schema.ts'

export type Period = { key: string; label: string; from: string; to: string; months: number[] }
export type Settings = {
  period: 'month' | 'quarter'
  extension: boolean
  special: number
  cash: boolean
  small: boolean
  configured: boolean
}
export type Line = {
  line: number
  label: string
  base?: { kz: string; cents: number }
  tax?: { kz?: string; cents: number }
  sum?: boolean
}
export type VatReturn = {
  period: Period
  settings: Settings
  lines: Line[]
  // Verbleibende Vorauszahlung (positiv) oder Überschuss (negativ), Kz 83, in Cent.
  due: number
  // Control value based on whole euros, never a recorded transmission.
  comparison: number
  special: number
  values: Record<string, number>
  blocked: string[]
  warnings: string[]
  notes: string[]
  required: boolean
  deadline?: { date: string; paragraph: string }
}
const engine = legacy.ustva
const dates = legacy.dates
const cents = (euro: number) => Math.round((Number(euro) || 0) * 100)
const pad = (n: number) => String(n).padStart(2, '0')
const names = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
]
const euro = (c: number) =>
  new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100)

export function settings(s: State): Settings {
  const firm = (fileFirm(s) ?? {}) as Record<string, unknown>
  const v = s.business?.vat
  return {
    period: v?.period ?? 'month',
    extension: v?.extension ?? false,
    special: v?.period === 'month' && v.extension ? (v.special ?? 0) : 0,
    // Ohne V3-Einstellung gilt die Versteuerungsart aus den übernommenen V2-Stammdaten, nach
    // dem Jahreswechsel die vorgetragene.
    cash: v ? v.cash : (s.business?.cash ?? firm.versteuerungsart === 'ist'),
    small: isSmallBusiness(s),
    configured: !!v,
  }
}

function monthEnd(year: number, month: number) {
  return year + '-' + pad(month) + '-' + pad(new Date(Date.UTC(year, month, 0)).getUTCDate())
}
export function period(year: number, key: string): Period {
  const m = /^(\d{4})-(?:(0[1-9]|1[0-2])|Q([1-4]))$/.exec(key)
  check(m && Number(m[1]) === year, 'Voranmeldungszeitraum außerhalb des Geschäftsjahres')
  if (m[2]) {
    const month = Number(m[2])
    return {
      key,
      label: names[month - 1] + ' ' + year,
      from: year + '-' + pad(month) + '-01',
      to: monthEnd(year, month),
      months: [month],
    }
  }
  const q = Number(m[3])
  return {
    key,
    label: q + '. Quartal ' + year,
    from: year + '-' + pad(q * 3 - 2) + '-01',
    to: monthEnd(year, q * 3),
    months: [q * 3 - 2, q * 3 - 1, q * 3],
  }
}
export function periods(s: State) {
  const quarter = settings(s).period === 'quarter'
  return Array.from({ length: quarter ? 4 : 12 }, (_, i) =>
    period(s.year, s.year + '-' + (quarter ? 'Q' + (i + 1) : pad(i + 1)))
  ).filter((p) => p.to >= journalStart(s))
}
// Zeitraum, der als Nächstes fällig ist: der letzte abgelaufene, sonst der erste.
export function current(s: State, day: string) {
  const list = periods(s)
  return [...list].reverse().find((p) => p.to < day) ?? list[0]
}

// Nur ältere Ausgleichsbuchungen stehen brutto auf
// 4736/4731 bzw. 5736/5731. Für die Voranmeldung wird die Buchung wie bei der Aufteilung im
// Rechnungsmodul in Entgelt und Steuer zerlegt (§ 17 Abs. 1 UStG: Entgeltminderung berichtigt
// Umsatzsteuer und Vorsteuer), Stornos spiegelbildlich.
const allowance: Record<string, number | undefined> = {
  '4736': 19,
  '4731': 7,
  '4730': undefined,
  '5736': 19,
  '5731': 7,
  '5730': undefined,
}
const taxAccount = (account: string, rate: number) =>
  account.startsWith('4') ? (rate === 7 ? '3801' : '3806') : rate === 7 ? '1401' : '1406'
const settled = /^(?:Skonto|Zahlungsdifferenz) zu Rechnung /
// Neue Ausgleichsbuchungen enthalten bereits Steuerzeilen. Nur Altbestände aufteilen.
function generated(s: State) {
  const rate = new Map<string, number>()
  const byId = new Map(s.entries.map((e) => [e.id, e]))
  for (const i of s.invoices) {
    if (i.journal) continue // Ausgleich bereits getrennt nach Netto und Steuer gebucht.
    const groups = (i.allowance?.split ?? []).filter((g) => g.net + g.tax)
    i.allowance?.entries?.forEach((key, k) => {
      if (!byId.get(key)?.settlementHash && groups[k]) rate.set(key, groups[k].rate)
    })
  }
  // Nach dem Lösen der Zahlung bleibt die Ausgleichsbuchung samt Storno ohne Bezug im Journal.
  for (const e of s.entries) {
    const base = e.reversalOf ? byId.get(e.reversalOf) : undefined
    if (base && settled.test(base.proof ?? '') && !rate.has(base.id)) rate.set(base.id, -1)
  }
  for (const e of s.entries)
    if (e.reversalOf && rate.has(e.reversalOf)) rate.set(e.id, rate.get(e.reversalOf)!)
  return rate
}
// Das Journal, wie die Voranmeldung es sieht: ohne Eröffnungsbuchungen (Saldenvortrag gegen
// 9000), Ausgleichsbuchungen in Entgelt und Steuer zerlegt. Die Teile behalten die Buchungs-ID.
export function journal(s: State): Entry[] {
  const entries = journalEntries(s)
  const rates = generated({ ...s, entries })
  const settlements = new Set(s.entries.filter((e) => e.settlementHash).map((e) => e.id))
  const small = settings(s).small
  return entries.flatMap((e) => {
    if (e.debit === '9000' || e.credit === '9000') return []
    const side = e.debit in allowance ? 'debit' : e.credit in allowance ? 'credit' : undefined
    if (!side) return [e]
    if (
      small &&
      e[side] === '4730' &&
      (e.settlementHash || (e.reversalOf && settlements.has(e.reversalOf)))
    )
      return [{ ...e, [side]: '4707' }]
    if (!rates.has(e.id)) return [e]
    const account = e[side]
    const stored = rates.get(e.id)!
    const rate = allowance[account] ?? (stored >= 0 ? stored : undefined)
    // Kleinunternehmer: Skonto auf § 19-Umsätze mindert Kz 48 (SKR04 2026: 4707).
    if (rate === 0 && account === '4730' && small) return [{ ...e, [side]: '4707' }]
    // Andere Sätze bleiben unverändert; 4730/5730 sperren dann die Aufbereitung bzw. zählen nicht.
    if (rate !== 7 && rate !== 19) return [e]
    const net = Math.round((e.cents * 100) / (100 + rate))
    return [
      { ...e, cents: net },
      { ...e, cents: e.cents - net, [side]: taxAccount(account, rate) },
    ].filter((x) => x.cents)
  })
}
const bookings = (rows: Entry[], source: ReturnType<typeof sourceRow>) =>
  rows.map((e) => ({
    datum: e.date,
    soll: e.debit,
    haben: e.credit,
    betrag: e.cents / 100,
    id: e.id,
    stornoVon: e.reversalOf,
    euNetto: source(e)?.euNetto,
  }))
// Bemessungsgrundlagen trägt ELSTER in vollen Euro ein (Anleitung USt 1 A), Steuer mit Cent.
const entered = (values: Record<string, number>) =>
  Object.fromEntries(
    Object.entries(values)
      .map(([k, c]) => [k, isVatBase(k) ? Math.trunc(c / 100) * 100 : c] as const)
      .filter(([, c]) => c)
      .sort(([a], [b]) => a.localeCompare(b))
  )
// Stimmen zwei Abgaben in den Werten überein, wie sie in ELSTER stehen?
export const sameFiling = (a: Record<string, number>, b: Record<string, number>) =>
  JSON.stringify(entered(a)) === JSON.stringify(entered(b))

// § 18 Abs. 2 UStG: Satz 4 (Neugründung: Monat im laufenden und folgenden Jahr) gilt für die
// Besteuerungszeiträume 2021 bis 2026 nur eingeschränkt; nach Satz 6 entscheidet dann die
// voraussichtliche bzw. auf ein Jahr hochgerechnete Steuer (Stand gesetze-im-internet.de, 16.12.2026).
export function frequencyHint(year: number) {
  if (year < 2021)
    return 'Voranmeldungszeitraum nach dem für das jeweilige Jahr geltenden § 18 UStG prüfen.'
  const limit = year < 2025 ? '7.500' : '9.000'
  const rule =
    'Regelfall ist das Kalendervierteljahr. Monatlich bei mehr als ' + limit + ' EUR Steuer im Vorjahr'
  return year <= 2026
    ? rule +
        '. ' +
        'Bei Gründung im Vorjahr wird die Steuer des Vorjahres auf ein Jahr hochgerechnet, bei Gründung ' +
        'im laufenden Jahr zählt die voraussichtliche Steuer (§ 18 Abs. 2 Satz 6 UStG, 2021 bis 2026). ' +
        'Vorratsgesellschaften und übernommene Firmenmäntel geben monatlich ab (§ 18 Abs. 2 Satz 5 UStG).'
    : rule + ' ' + 'sowie im Jahr der Gründung und im Folgejahr (§ 18 Abs. 2 Satz 2 und 4 UStG).'
}
// Konten, deren Steuer auch ein Kleinunternehmer schuldet oder die eine Prüfung verlangen: Ist
// eines bebucht, ist die Voranmeldung nicht schon wegen § 19 UStG entbehrlich (§ 18 Abs. 4a UStG).
const liable = [
  '3801',
  '3802',
  '3804',
  '3806',
  '3807',
  '3808',
  '3809',
  '3819',
  '3832',
  '3834',
  '3835',
  '3837',
  '3839',
  '3852',
]

// Die Kennzahlen eines Zeitraums. drittland = Anteil der auf 3837 gebuchten § 13b-Leistungen,
// der als Bauleistung oder Leistung eines Drittlandsunternehmers in Kz 84/85 gehört (Cent).
export function vatReturn(s: State, key: string, drittland = 0): VatReturn {
  return calculate(s, period(s.year, key), drittland, {}).report
}

type Additional = {
  rc13b?: { netto19: number; netto7: number }
  steuerfrei?: { mitVorsteuer: number; ohneVorsteuer: number }
  gebucht13b?: { drittlandNetto: number }
}

// The connected year file uses the same source, corrections and blockers as the
// journal. Custom ranges are summaries, not additional filing periods.
export function fileVat(s: State, from: string, to: string, extra: Additional = {}) {
  const match = [
    '01',
    '02',
    '03',
    '04',
    '05',
    '06',
    '07',
    '08',
    '09',
    '10',
    '11',
    '12',
    'Q1',
    'Q2',
    'Q3',
    'Q4',
  ]
    .map((key) => period(s.year, s.year + '-' + key))
    .find((p) => p.from === from && p.to === to)
  const p = match ?? { from, to, months: [], key: '', label: 'Auswertung' }
  const { report, u } = calculate(
    s,
    p,
    Math.round((extra.gebucht13b?.drittlandNetto ?? 0) * 100),
    extra
  )
  const hints = match
    ? report.warnings
    : [
        ...report.warnings,
        'Freier Zeitraum. Keine Voranmeldung und kein Abzug einer Sondervorauszahlung.',
      ]
  return {
    ...u,
    kz39: report.special / 100,
    kz83: report.due / 100,
    gesperrt: !!report.blocked.length,
    sperrgrund: report.blocked.join(' '),
    hinweise: [...report.notes, ...hints],
  }
}

function calculate(s: State, p: Period, drittland: number, extra: Additional) {
  const o = settings(s)
  check(Number.isSafeInteger(drittland), 'Drittlandsanteil prüfen')
  const rows = journal(s)
  const u = engine.berechne(bookings(rows, sourceRow(s)), p.from, p.to, {
    pruefeBemessungsgrundlagen: true,
    eigeneKonten: ownAccounts(s),
    versteuerungsart: o.cash ? 'ist' : 'soll',
    kleinunternehmer: o.small,
    rc13b: extra.rc13b,
    steuerfrei: extra.steuerfrei,
    gebucht13b: { drittlandNetto: drittland / 100 },
  })
  const blocked: string[] = []
  const warnings: string[] = []
  if (u.gesperrt) blocked.push(u.sperrgrund)
  if (
    s.entries.some(
      (e) => e.date >= p.from && e.date <= p.to && !e.settlementHash && settled.test(e.proof ?? '')
    )
  )
    warnings.push(
      'Ältere Brutto-Ausgleichsbuchung. Die UStVA teilt Skonto rechnerisch auf. Steuerkonten und Ergebnis im Abschluss prüfen und gegebenenfalls durch Storno und neue Zuordnung berichtigen.'
    )
  const inPeriod = rows.filter((e) => e.date >= p.from && e.date <= p.to)
  const templates = new Map(
    ownAccounts(s)
      .filter((k) => k?.vorlage)
      .map((k) => [k.nr, k.vorlage])
  )
  const template = (nr: string): string => templates.get(nr) ?? nr
  const sides = (e: Entry) => [template(e.debit), template(e.credit)]
  const saldo = (nr: string) =>
    inPeriod.reduce(
      (t, e) =>
        t + (template(e.credit) === nr ? e.cents : 0) - (template(e.debit) === nr ? e.cents : 0),
      0
    )
  // Beträge, die in keiner Kennzahl stehen. Steuerwirksame sperren, nachrichtliche melden.
  const open = [...u.nichtZugeordnet, ...(saldo('3800') ? ['3800'] : [])]
  // Im SKR04 2026 reservierte frühere Provisionskonten. Ältere Abschlüsse bleiben lesbar.
  if (s.year >= 2026) {
    const reserved = ['4566', '4574', '4576', '4579'].filter((nr) => saldo(nr))
    if (reserved.length)
      blocked.push('Im SKR04 2026 reservierte Konten prüfen · ' + reserved.join(', '))
  }
  const taxRelevant = open.filter((nr) => !/^14[13]/.test(nr))
  if (taxRelevant.length)
    blocked.push(
      'Auf den Konten ' +
        taxRelevant.join(', ') +
        ' stehen Beträge, die OpenBilanz keiner Kennzahl zuordnen kann (Konto ohne Steuersatz oder ' +
        'ohne eindeutige Vordruckzeile). Die Voranmeldung wäre unvollständig. Auf ein Konto mit ' +
        'Steuersatz umbuchen, z. B. Erlöse auf 4400 (19 %) oder 4300 (7 %), Umsatzsteuer auf 3806 ' +
        'oder 3801, § 13b-Steuer auf 3837/1407, Erwerbsteuer auf 3804/1404.'
    )
  // Der Anteil folgt dem Vorzeichen des 3837-Saldos: Ein Storno im Zeitraum kann ihn negativ machen.
  const rc = saldo('3837')
  if (
    drittland &&
    (Math.sign(drittland) !== Math.sign(rc) ||
      Math.round((Math.abs(drittland) * 19) / 100) > Math.abs(rc))
  )
    blocked.push(
      'Der angegebene Anteil für Bauleistungen und Drittland passt nicht zu den auf 3837 gebuchten ' +
        '§ 13b-Leistungen (größer als der Saldo oder mit anderem Vorzeichen). Eingabe prüfen.'
    )
  const inputs = open.filter((nr) => /^14[13]/.test(nr))
  if (inputs.length)
    warnings.push(
      'Vorsteuer auf den Konten ' +
        inputs.join(', ') +
        ' ist nicht in Kz 66 enthalten (aufzuteilende oder gesondert zu meldende Vorsteuer).'
    )
  // Altbestände, manuelle Buchungen und neue aufgeteilte Zahlungen gemeinsam prüfen.
  // Weicht die gebuchte Steuer von der Steuer auf die Netto-Erlöse ab, sind die
  // Erlöse vermutlich brutto gebucht und Kz 81/86 wären zu hoch.
  if (!o.small)
    for (const [rate, account, list, computed] of [
      [19, '3806', engine.ERLOES_19, cents(u.ust19)],
      [7, '3801', engine.ERLOES_7, cents(u.ust7)],
    ] as const) {
      const booked = saldo(account)
      const count = inPeriod.filter((e) => sides(e).some((nr) => list.includes(nr))).length
      if (Math.abs(booked - computed) > Math.max(1, count))
        blocked.push(
          'Umsatzsteuer ' +
            rate +
            ' % passt nicht zu den Erlösen: Aus den Erlöskonten ergeben sich ' +
            euro(computed) +
            ' EUR Steuer, auf Konto ' +
            account +
            ' sind ' +
            euro(booked) +
            ' EUR gebucht. Vermutlich wurden Erlöse brutto gebucht. Erlös netto auf das Erlöskonto ' +
            'und die Steuer getrennt auf ' +
            account +
            ' buchen.'
        )
    }
  const v = (k: string) => cents(u['kz' + k])
  const special = p.key === s.year + '-12' ? o.special : 0
  const due = cents(u.kz83) - special
  const values: Record<string, number> = {}
  for (const k of [
    '81',
    '86',
    '87',
    '41',
    '43',
    '48',
    '89',
    '93',
    '46',
    '47',
    '84',
    '85',
    '60',
    '21',
    '45',
    '66',
    '61',
    '62',
    '67',
    '65',
    '69',
  ])
    if (v(k)) values[k] = v(k)
  if (special) values['39'] = special
  values['83'] = due
  for (const [kz, value] of Object.entries(values)) {
    if (!fitsVatField(kz, value) || (kz === '39' && value < 0))
      blocked.push('Kz ' + kz + ' liegt außerhalb des zulässigen ELSTER-Betragsbereichs.')
  }
  const taxTotal =
    cents(u.ust19) + cents(u.ust7) + cents(u.ustErwerb19) + cents(u.ustErwerb7) + v('47') + v('85')
  const inputTotal = v('66') + v('61') + v('62') + v('67')
  const lines: Line[] = [
    {
      line: 13,
      label: 'Steuerpflichtige Umsätze zum Steuersatz von 19 %',
      base: { kz: '81', cents: v('81') },
      tax: { cents: cents(u.ust19) },
    },
    {
      line: 14,
      label: 'Steuerpflichtige Umsätze zum Steuersatz von 7 %',
      base: { kz: '86', cents: v('86') },
      tax: { cents: cents(u.ust7) },
    },
    {
      line: 15,
      label: 'Steuerpflichtige Umsätze zum Steuersatz von 0 %',
      base: { kz: '87', cents: v('87') },
    },
    {
      line: 19,
      label: 'Innergemeinschaftliche Lieferungen an Abnehmer mit USt-IdNr.',
      base: { kz: '41', cents: v('41') },
    },
    {
      line: 22,
      label: 'Weitere steuerfreie Umsätze mit Vorsteuerabzug (z. B. Ausfuhr)',
      base: { kz: '43', cents: v('43') },
    },
    {
      line: 23,
      label: 'Steuerfreie Umsätze ohne Vorsteuerabzug (§ 4 Nr. 8 bis 29, § 19 Abs. 1 UStG)',
      base: { kz: '48', cents: v('48') },
    },
    {
      line: 25,
      label: 'Innergemeinschaftliche Erwerbe zum Steuersatz von 19 %',
      base: { kz: '89', cents: v('89') },
      tax: { cents: cents(u.ustErwerb19) },
    },
    {
      line: 26,
      label: 'Innergemeinschaftliche Erwerbe zum Steuersatz von 7 %',
      base: { kz: '93', cents: v('93') },
      tax: { cents: cents(u.ustErwerb7) },
    },
    {
      line: 30,
      label: 'Sonstige Leistungen eines EU-Unternehmers (§ 13b Abs. 1 UStG)',
      base: { kz: '46', cents: v('46') },
      tax: { kz: '47', cents: v('47') },
    },
    {
      line: 32,
      label: 'Andere Leistungen (§ 13b Abs. 2 UStG, z. B. Bau, Drittland)',
      base: { kz: '84', cents: v('84') },
      tax: { kz: '85', cents: v('85') },
    },
    {
      line: 34,
      label: 'Umsätze, für die der Leistungsempfänger die Steuer schuldet (§ 13b Abs. 5 UStG)',
      base: { kz: '60', cents: v('60') },
    },
    {
      line: 35,
      label: 'Nicht steuerbare sonstige Leistungen (§ 18b Satz 1 Nr. 2 UStG)',
      base: { kz: '21', cents: v('21') },
    },
    {
      line: 36,
      label: 'Übrige nicht steuerbare Umsätze (Leistungsort nicht im Inland)',
      base: { kz: '45', cents: v('45') },
    },
    { line: 37, label: 'Umsatzsteuer', tax: { cents: taxTotal }, sum: true },
    {
      line: 38,
      label: 'Vorsteuerbeträge aus Rechnungen von anderen Unternehmern',
      tax: { kz: '66', cents: v('66') },
    },
    {
      line: 39,
      label: 'Vorsteuerbeträge aus dem innergemeinschaftlichen Erwerb',
      tax: { kz: '61', cents: v('61') },
    },
    { line: 40, label: 'Entstandene Einfuhrumsatzsteuer', tax: { kz: '62', cents: v('62') } },
    {
      line: 41,
      label: 'Vorsteuerbeträge aus Leistungen im Sinne des § 13b UStG',
      tax: { kz: '67', cents: v('67') },
    },
    {
      line: 46,
      label: 'Nachsteuer und Steuer infolge des Wechsels der Besteuerungsform',
      tax: { kz: '65', cents: v('65') },
    },
    {
      line: 47,
      label: 'In Rechnungen unrichtig oder unberechtigt ausgewiesene Steuer (§ 14c UStG)',
      tax: { kz: '69', cents: v('69') },
    },
    {
      line: 48,
      label: 'Umsatzsteuer-Vorauszahlung/Überschuss',
      tax: { cents: taxTotal - inputTotal + v('65') + v('69') },
      sum: true,
    },
    {
      line: 49,
      label: 'Abzug der festgesetzten Sondervorauszahlung',
      tax: { kz: '39', cents: special },
    },
    {
      line: 50,
      label: due < 0 ? 'Verbleibender Überschuss' : 'Verbleibende Umsatzsteuer-Vorauszahlung',
      tax: { kz: '83', cents: due },
      sum: true,
    },
  ]
  // Zeile 48 muss mit der Fachlogik übereinstimmen, sonst fehlt eine Zeile in der Anzeige.
  if (taxTotal - inputTotal + v('65') + v('69') !== cents(u.kz83))
    blocked.push('Die Zeilen der Voranmeldung ergeben nicht die berechnete Zahllast. Bitte melden.')
  const owed = v('47') + v('85') + cents(u.ustErwerb19) + cents(u.ustErwerb7)
  const required = !o.small || owed !== 0 || cents(u.kz83) !== 0 || liable.some((nr) => saldo(nr) !== 0)
  const notes = u.hinweise.filter((h) => !(u.gesperrt && u.sperrgrund.includes(h)))
  // Check the actual whole-euro entries. An acquisition below one euro
  // may leave deductible input tax while the optional base drops out.
  if (v('61') && !Math.trunc(v('89') / 100) && !Math.trunc(v('93') / 100))
    notes.push(
      'Vorsteuer in Kz 61 steht ohne volle Euro in Kz 89 oder 93. Erwerbsgrundlage und Steuer mit den Originalbelegen abgleichen. ELSTER kann dazu einen Hinweis ausgeben.'
    )
  const taxFromWholeEuros =
    (Math.trunc(v('81') / 100) + Math.trunc(v('89') / 100)) * 19 +
    (Math.trunc(v('86') / 100) + Math.trunc(v('93') / 100)) * 7
  const comparison = taxFromWholeEuros + v('47') + v('85') - inputTotal + v('65') + v('69') - special
  if (p.key && !blocked.length && comparison !== due)
    notes.push(
      'Kz 83 aus der Buchhaltung ergibt ' +
        euro(due) +
        ' EUR. Mit den vollen Euro der Bemessungsgrundlagen ergeben sich rechnerisch ' +
        euro(comparison) +
        ' EUR. Den Betrag vor der Abgabe mit ELSTER abgleichen.'
    )
  if (o.cash && !u.gesperrt)
    notes.push(
      'Ist-Versteuerung (§ 20 UStG): Die Kennzahlen folgen dem Buchungsdatum. Erlöse deshalb mit dem ' +
        'Zahlungseingang buchen; über Forderungen gebuchte Rechnungen sperren den Zeitraum.'
    )
  if (!o.cash && !o.small)
    notes.push(
      'Soll-Versteuerung (§ 13 Abs. 1 Nr. 1 Buchst. a UStG): Die Steuer entsteht mit Ablauf des ' +
        'Zeitraums, in dem die Leistung ausgeführt wurde - auch wenn noch nicht bezahlt ist. Die ' +
        'Kennzahlen folgen dem Buchungsdatum; Erlöse daher zum Leistungsdatum buchen, nicht erst ' +
        'mit dem Zahlungseingang.'
    )
  if (v('46'))
    notes.push(
      'Auf 3837 gebuchte § 13b-Leistungen stehen in Kz 46/47 (Leistungen von Unternehmern aus dem ' +
        'übrigen Gemeinschaftsgebiet). Bauleistungen oder Leistungen aus dem Drittland gehören in ' +
        'Kz 84/85 - diesen Anteil unten angeben.'
    )
  const unsealed = p.months.filter((m) => !s.closed.includes(m))
  if (unsealed.length && required)
    warnings.push(
      'Noch nicht abgeschlossen: ' +
        unsealed.map((m) => names[m - 1]).join(', ') +
        '. Buchungen dieses Zeitraums können sich noch ändern.'
    )
  if (!o.configured && required)
    warnings.push(
      'Voranmeldungszeitraum noch nicht festgelegt, deshalb Monat angenommen. ' + frequencyHint(s.year)
    )
  const deadline = required ? dates.ustvaFrist(p.to, { dauerfrist: o.extension }) : null
  const report: VatReturn = {
    period: p,
    settings: o,
    lines,
    due,
    comparison,
    special,
    values,
    blocked,
    warnings,
    notes,
    required,
    deadline: deadline ? { date: deadline.frist, paragraph: deadline.paragraph } : undefined,
  }
  return { report, u }
}

// Buchungen des Zeitraums, aus denen eine Kennzahl stammt (nach den Regeln der Berechnung).
export function sources(s: State, key: string, kz: string) {
  const p = period(s.year, key)
  const o = { kleinunternehmer: settings(s).small, eigeneKonten: ownAccounts(s) }
  const ids = new Set(
    journal(s)
      .filter((e) => e.date >= p.from && e.date <= p.to && engine.traegtBei(kz, e.debit, e.credit, o))
      .map((e) => e.id)
  )
  return s.entries.filter((e) => ids.has(e.id))
}

// Werte zum Abtippen in ELSTER: Bemessungsgrundlagen in vollen Euro (Anleitung USt 1 A),
// Steuerbeträge mit Cent. Die Steuer zu Kz 81/86/89/93 rechnet ELSTER selbst.
export function elster(r: VatReturn) {
  const order = [
    '81',
    '86',
    '87',
    '41',
    '43',
    '48',
    '89',
    '93',
    '46',
    '47',
    '84',
    '85',
    '60',
    '21',
    '45',
    '66',
    '61',
    '62',
    '67',
    '65',
    '69',
    '39',
    '83',
  ]
  const fields = entered(r.values)
  fields['83'] = r.values['83']
  // ERiC requires both entries even when one side becomes zero. Omit
  // optional pairs only if both amounts are zero after truncation.
  for (const [base, tax] of [
    ['46', '47'],
    ['84', '85'],
  ]) {
    if (fields[base] || fields[tax]) {
      fields[base] ??= 0
      fields[tax] ??= 0
    }
  }
  return order
    .filter((k) => Object.hasOwn(fields, k))
    .map((k) => {
      const c = fields[k]
      const text = isVatBase(k) ? String(Math.trunc(c / 100)) : euro(c).replace(/\./g, '')
      return { kz: k, text }
    })
}
export const elsterText = (r: VatReturn) =>
  [
    'Umsatzsteuer-Voranmeldung ' + r.period.label + ' (Aufbereitung OpenBilanz, kein Versand)',
    ...elster(r).map((x) =>
      x.kz === '83' && r.comparison !== r.due
        ? 'Kz 83 laut Buchhaltung ' +
          x.text +
          ' EUR. Mit vollen Euro rechnerisch ' +
          euro(r.comparison) +
          ' EUR. Mit ELSTER abgleichen.'
        : 'Kz ' + x.kz + ' · ' + x.text
    ),
  ].join('\n')
