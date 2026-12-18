import { requiredTotals } from './required-fields.ts'
import { z } from 'zod'
import legacy from '../fachlogik/index.cjs'
import type { V2Record } from '../database/v2.ts'

// Same fields for the journal and the year-file editor. Never infer tax elections
// from a balanced ledger. A blank form describes a preliminary first draft.
export const fiscalFields = [
  { key: 'status', label: 'Berichtsstatus', choices: { V: 'Vorläufig', E: 'Endgültig' } },
  { key: 'openingEnd', label: 'Ende des ersten Wirtschaftsjahres' },
  { key: 'office', label: 'Vierstellige Bundesfinanzamtsnummer bei Eröffnung ohne Steuernummer' },
  {
    key: 'revision',
    label: 'Überarbeitung',
    choices: { E: 'Erstmalig', B: 'Berichtigt', G: 'Geändert', BG: 'Berichtigt und geändert' },
  },
  {
    key: 'basis',
    label: 'Rechnungslegung',
    choices: {
      HGBM: 'Handelsbilanz mit Überleitung',
      HAOE: 'Einheitsbilanz · gleiche Werte',
      AO: 'Gebuchte Steuerbilanz',
    },
  },
  { key: 'business', label: 'Gegenstand des Unternehmens' },
  { key: 'house', label: 'Hausnummer des Firmensitzes' },
  { key: 'country', label: 'Land des Firmensitzes' },
  {
    key: 'accounts',
    label:
      'Kontennachweise bei Direkteingabe · je Zeile Konto und Saldo in EUR (Soll positiv, Haben negativ)',
    example: '1800;25000,00\n2900;-25000,00',
  },
  {
    key: 'changes',
    label:
      'Wertänderungen · je Zeile Bilanzposition, GuV-Position und Differenz zum Handelswert der Bilanzposition in EUR (Steuerwert minus Handelswert). Bei Untergliederung anschließend GuV-Konto und ggf. Bilanzkonto angeben',
    example: 'P.B.3;gkv.8;-150,00;6310',
  },
  {
    key: 'assets',
    label: 'Anlagenbestand während des Geschäftsjahres',
    choices: {
      register: 'Anlagenverzeichnis auswerten',
      none: 'Geprüft · keine Anlagen oder Bewegungen',
    },
  },
  { key: 'previous', label: 'Betriebsvermögen Ende Vorjahr in EUR' },
  { key: 'correction', label: 'Kapitalanpassung Vorjahr in EUR' },
  { key: 'distribution', label: 'Entnahmen und Ausschüttungen in EUR' },
  { key: 'contribution', label: 'Einlagen in EUR' },
] as const
const inputSchema = z.strictObject({
  status: z.enum(['V', 'E']).default('V'),
  openingEnd: z.string().trim().optional(),
  office: z.string().trim().default(''),
  revision: z.enum(['E', 'B', 'G', 'BG']).default('E'),
  basis: z.enum(['HGBM', 'HAOE', 'AO']).default('HGBM'),
  business: z.string().trim().max(500).default(''),
  house: z.string().trim().max(30).default(''),
  country: z.string().trim().max(80).default(''),
  accounts: z.string().trim().max(300000).default(''),
  changes: z.string().trim().max(50000).default(''),
  assets: z.enum(['register', 'none']).default('register'),
  previous: z.string().trim().default(''),
  correction: z.string().trim().default(''),
  distribution: z.string().trim().default(''),
  contribution: z.string().trim().default(''),
})
export function fiscalInput(raw: unknown, errors: string[]) {
  const parsed = inputSchema.safeParse(raw ?? {})
  if (
    !parsed.success ||
    Object.values(parsed.data).some((x) =>
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(x)
    )
  ) {
    errors.push('E-Bilanz-Angaben prüfen.')
    return inputSchema.parse({})
  }
  return parsed.data
}
type Form = z.infer<typeof inputSchema>
function cents(value: string | undefined) {
  if (!value || !/^-?\d{1,12}([,.]\d{1,2})?$/.test(value)) return NaN
  return Math.round(Number(value.replace(',', '.')) * 100)
}
export function accounts(value: string, errors: string[]) {
  const totals = new Map<string, number>()
  let sum = 0
  for (const line of value.split(/\r?\n/)) {
    const [account, raw, ...extra] = line.split(';').map((x) => x.trim())
    const n = cents(raw)
    sum += n
    if (
      extra.length ||
      !/^\d{4}$/.test(account) ||
      totals.has(account) ||
      !Number.isSafeInteger(n) ||
      !Number.isSafeInteger(sum)
    ) {
      errors.push(
        'Kontennachweise prüfen. Je Konto genau einen Saldo ohne Tausendertrennzeichen eingeben.'
      )
      return new Map<string, number>()
    }
    totals.set(account, n)
  }
  if (sum !== 0) errors.push('Kontennachweise sind nicht ausgeglichen.')
  return totals
}

type Adjustment = {
  side: 'bsAss' | 'bsEqLiab'
  position: string
  income: string
  amount: number
  effect: number
  incomeAmount: number
  incomeAccount: string
  balanceAccount: string
}
type Result = ReturnType<typeof legacy.calc.berechne>
const cent = (euro: number) => Math.round(euro * 100)
export function fiscal(
  form: Form,
  closing: { werte: Record<'aktiva' | 'passiva' | 'guv', Record<string, unknown>> },
  result: Result,
  opening: boolean,
  method: string,
  errors: string[],
  warnings: string[]
) {
  const changes: Adjustment[] = []
  const transfers: { side: 'bsAss' | 'bsEqLiab' | 'isChangeNetIncome'; tag: string; value: number }[] =
    []
  const taxable = structuredClone(closing)
  const { aktiva, passiva } = result.bilanz
  let profit = cent(result.guv.jahresergebnis)
  let equity = cent(passiva['P.A'] ?? 0)
  if (form.changes) {
    if (opening || form.basis !== 'HGBM')
      errors.push('Überleitung nur für einen handelsrechtlichen Jahresabschluss erfassen.')
    const schema = legacy.positions.guvSchema(method)
    const income = schema.flatMap((p) => [p, ...(p.kinder ?? [])])
    const used = new Set<string>()
    for (const line of form.changes.split(/\r?\n/)) {
      const [bs, pl, raw, incomeAccount = '', balanceAccount = '', ...extra] = line
        .split(';')
        .map((x) => x.trim())
      const value = cents(raw)
      const guv = income.find((p) => p.id === pl)
      const asset = Object.hasOwn(aktiva, bs)
      const position = legacy.taxonomy.bilanzElement(bs)
      const values = asset ? aktiva : passiva
      const children = Object.keys(values).filter((key) => key.startsWith(bs + '.'))
      const parent = schema.find((p) => p.kinder?.some((c) => c.id === pl))
      const tag = guv && legacy.taxonomy.guvElement(guv.id)
      // Only current-period value changes to a single non-equity line.
      // Reclassifications, fixed asset differences and carryforwards need further information.
      if (
        extra.length ||
        !Number.isSafeInteger(value) ||
        !value ||
        !position ||
        !tag ||
        !guv ||
        !['A', 'E'].includes(guv.art ?? '') ||
        !(asset ? /^(B\.|C$)/.test(bs) : Object.hasOwn(passiva, bs) && /^P\.(B\.|C\.|D$)/.test(bs)) ||
        used.has(bs) ||
        [...used].some((id) => id.startsWith(bs + '.') || bs.startsWith(id + '.')) ||
        children.some((id) => values[id] !== 0) ||
        guv.kinder?.some((c) => result.guv.werte[c.id] !== 0) ||
        (parent &&
          result.guv.werte[parent.id] &&
          !parent.kinder?.some((c) => result.guv.werte[c.id])) ||
        (bs === 'B.II' && result.bilanz.eingefordertesKapitalOffen > 0) ||
        cent((asset ? aktiva : passiva)[bs] ?? 0) + value < 0
      ) {
        errors.push(
          'Überleitung prüfen. Nur laufende Wertänderungen je Bilanzposition mit einer passenden GuV-Position sind unterstützt.'
        )
        break
      }
      used.add(bs)
      const effect = asset ? value : -value
      changes.push({
        side: asset ? 'bsAss' : 'bsEqLiab',
        position,
        income: tag,
        incomeAccount,
        balanceAccount,
        amount: value / 100,
        effect: effect / 100,
        incomeAmount: (guv.art === 'A' ? -effect : effect) / 100,
      })
      const side = asset ? 'aktiva' : 'passiva'
      taxable.werte[side][bs] = (cent(values[bs] ?? 0) + value) / 100
      for (const child of children) delete taxable.werte[side][child]
      for (const child of guv.kinder ?? []) delete taxable.werte.guv[child.id]
      taxable.werte.guv[pl] =
        (cent(legacy.calc.num(taxable.werte.guv[pl])) + (guv.art === 'A' ? -effect : effect)) / 100
      profit += effect
      equity += effect
    }
  }
  // B.15.1: the recipient applies each delta only to its named position.
  // Compute a second complete balance sheet including calculated totals.
  if (changes.length) {
    const target = legacy.calc.berechne(taxable)
    const b = target.bilanz
    if (
      !b.ausgeglichen ||
      cent(b.passiva['P.A']) !== equity ||
      cent(target.guv.jahresergebnis) !== profit ||
      equity < 0 ||
      passiva['P.A'] < 0 ||
      !Number.isSafeInteger(profit) ||
      !Number.isSafeInteger(equity)
    ) {
      errors.push('Überleitung rechnerisch nicht darstellbar. Gliederung und Eigenkapital prüfen.')
    }
    const delta = (
      side: 'bsAss' | 'bsEqLiab' | 'isChangeNetIncome',
      tag: string | null,
      before: number,
      after: number
    ) => {
      const value = cent(after) - cent(before)
      if (!value) return
      if (!tag || !Number.isSafeInteger(value))
        errors.push('Taxonomieposition der Wertänderung prüfen.')
      else transfers.push({ side, tag, value: value / 100 })
    }
    for (const side of ['aktiva', 'passiva'] as const) {
      const asset = side === 'aktiva'
      const kind = asset ? 'bsAss' : 'bsEqLiab'
      const total = asset ? 'summeAktiva' : 'summePassiva'
      delta(
        kind,
        legacy.taxonomy.bilanzElement(asset ? 'AKTIVA_SUMME' : 'PASSIVA_SUMME'),
        result.bilanz[total],
        b[total]
      )
      for (const [id, value] of Object.entries(b[side]))
        delta(kind, legacy.taxonomy.bilanzElement(id), result.bilanz[side][id] ?? 0, value)
    }
    const facts = (r: Result) =>
      new Map(
        legacy.taxonomy
          .guvFakten(method, legacy.positions.guvSchema(method), r.guv.werte)
          .map((f) => [f.el, f.wert])
      )
    const from = facts(result),
      to = facts(target)
    for (const tag of new Set([...from.keys(), ...to.keys()]))
      delta('isChangeNetIncome', tag, from.get(tag) ?? 0, to.get(tag) ?? 0)
  }
  const bvv: Record<string, number> = {}
  const inputs = [form.previous, form.correction, form.distribution, form.contribution]
  if (inputs.some(Boolean)) {
    const [prev, adj, dist, paid] = inputs.map(cents)
    if (
      opening ||
      ![prev, adj, dist, paid, equity, profit].every(Number.isSafeInteger) ||
      dist < 0 ||
      paid < 0
    ) {
      errors.push(
        'Alle vier Werte des Betriebsvermögensvergleichs für den Jahresabschluss eintragen, auch Nullwerte.'
      )
    } else if (equity - prev - adj + dist - paid !== profit) {
      errors.push('Betriebsvermögensvergleich weicht vom steuerlichen Jahresergebnis ab.')
    } else {
      Object.assign(bvv, {
        'BVV.profitLoss': profit / 100,
        'BVV.profitLoss.assetsCurrentYear': equity / 100,
        'BVV.profitLoss.assetsPreviousYear': (prev + adj) / 100,
        'BVV.profitLoss.assetsPreviousYear.assets': prev / 100,
        'BVV.profitLoss.assetsPreviousYear.capAdjustments': adj / 100,
        'BVV.profitLoss.withdrawalDistrib': dist / 100,
        'BVV.profitLoss.contribution': paid / 100,
      })
    }
  }
  if (!form.business || !form.country)
    warnings.push('Unternehmensgegenstand und Land des Firmensitzes ergänzen.')
  if (form.status !== 'E')
    warnings.push('Vorläufiger Einzelabschluss vor Ergebnisverwendung. Keine Freigabe zur Veranlagung.')
  return { form, changes, transfers, bvv, profit: profit / 100 }
}

type Movement = {
  account: string
  cost: number
  first: boolean
  released: boolean
  prior: number
  regular: number
  impairment: number
}
export type AssetColumn = { tag: string; values: Record<string, number | null> }
export function grossAssets(
  firm: V2Record,
  start: string,
  end: string,
  actual: Record<string, number>,
  warnings: string[],
  none = false,
  opening = false
) {
  const t = legacy.transfer
  const opt = { gjBeginnMonat: Number(start.slice(5, 7)) }
  const year = opening ? t.anschaffungsJahr({ anschaffungsdatum: start }, opt) : Number(end.slice(0, 4))
  const rows: Movement[] = []
  const lookup = legacy.accounts.kontoFinderMit(
    Array.isArray(firm.eigeneKonten) ? firm.eigeneKonten : []
  )
  const missing = () => {
    warnings.push(
      'Anlagenspiegel fehlt. Anlagenverzeichnis, Geschäftsjahr und Buchwerte je Bilanzposition abstimmen.'
    )
    return []
  }
  const native = z
    .array(
      z.strictObject({
        account: z.string(),
        cost: z.int(),
        first: z.boolean(),
        released: z.boolean(),
        prior: z.int(),
        regular: z.int(),
        impairment: z.int(),
      })
    )
    .safeParse(firm.nativeRegister)
  if (native.success && native.data.length) {
    for (const row of native.data) {
      if (!opening) rows.push(row)
      else if (!row.first) rows.push({ ...row, released: false, regular: 0, impairment: 0 })
    }
  } else if (Array.isArray(firm.anlagen) && firm.anlagen.length) {
    if (
      !opening &&
      (!start.endsWith('-01') || opt.gjBeginnMonat !== (Number(end.slice(5, 7)) % 12) + 1)
    )
      return missing()
    for (const asset of firm.anlagen) {
      if (
        !asset ||
        !z.iso.date().safeParse(asset.anschaffungsdatum).success ||
        (asset.abgangDatum &&
          (!z.iso.date().safeParse(asset.abgangDatum).success ||
            asset.abgangDatum < asset.anschaffungsdatum))
      )
        return missing()
      // The opening statement is a snapshot. Later acquisitions and the
      // current year's depreciation and disposals do not enter its balances.
      if (
        opening &&
        (asset.anschaffungsdatum > start || (asset.abgangDatum && asset.abgangDatum < start))
      )
        continue
      const bought = t.anschaffungsJahr(asset, opt),
        sold = t.abgangsJahr(asset, opt)
      if (bought > year || (sold && sold < year)) continue
      if (
        !Number.isInteger(Number(asset.nutzungsdauer)) ||
        Number(asset.nutzungsdauer) <= 0 ||
        Number(asset.nutzungsdauer) > 200
      )
        return missing()
      const dep = opening ? { afa: 0, teilwert: 0 } : t.afaImJahr(asset, year, opt)
      rows.push({
        account: String(asset.konto),
        cost: cent(legacy.calc.num(asset.anschaffungskosten)),
        first: bought === year,
        released: !opening && sold === year,
        prior: cent(t.afaKumuliert(asset, year - 1, opt)),
        regular: cent(dep.afa),
        impairment: cent(dep.teilwert || 0),
      })
    }
  }
  if (none) {
    if (rows.length || actual.A) return missing()
    return [
      {
        tag: 'bs.ass.fixAss',
        values: {
          all: 0,
          gross: 0,
          'grossCost.beginning': 0,
          'gross.addition': 0,
          'gross.release': 0,
          'gross.movements': 0,
          accDepr: 0,
          'accDepr.beginning': 0,
          'accDepr.addition': 0,
          'accDepr.release': 0,
          'accDepr.movements': 0,
          'accDepr.DeprPeriod': 0,
          'accDepr.DeprPeriod.regular': 0,
          'accDepr.DeprPeriod.extraordinary': 0,
          'accDepr.DeprPeriod.impairment': 0,
          'accDepr.DeprPeriod.EStG7g_2': 0,
          'accDepr.DeprPeriod.EStG6b_3': 0,
          revaluation: 0,
        },
      },
    ]
  }
  if (!rows.length) return missing()
  const totals = new Map<string, Record<string, number>>()
  for (const row of rows) {
    const { account, cost, first, released, prior, regular, impairment } = row
    const pos = lookup(account)?.pos
    const dep = regular + impairment
    if (
      !pos ||
      !['A.I', 'A.II', 'A.III'].includes(pos) ||
      ![cost, prior, regular, impairment].every((x) => Number.isSafeInteger(x) && x >= 0) ||
      !cost ||
      prior + dep > cost
    )
      return missing()
    const keys = [pos, 'A']
    if (pos === 'A.II' && equipment[account]) {
      let tag = legacy.taxonomy.bilanzElement(pos)!
      for (const component of equipment[account].split('.')) {
        tag += '.' + component
        keys.push(tag)
      }
    } else if (pos === 'A.II') return missing()
    for (const key of keys) {
      const v = totals.get(key) ?? {}
      const values = {
        gross: released ? 0 : cost,
        'grossCost.beginning': first ? 0 : cost,
        'gross.addition': first ? cost : 0,
        'gross.release': released ? cost : 0,
        accDepr: released ? 0 : prior + dep,
        'accDepr.beginning': prior,
        'accDepr.DeprPeriod': dep,
        'accDepr.DeprPeriod.regular': regular,
        'accDepr.DeprPeriod.extraordinary': impairment,
        'accDepr.release': released ? prior + dep : 0,
        all: released ? 0 : cost - prior - dep,
      }
      for (const [name, n] of Object.entries(values)) v[name] = (v[name] ?? 0) + n
      totals.set(key, v)
    }
  }
  const columns: AssetColumn[] = []
  for (const key of [
    'A',
    'A.I',
    'A.II',
    'A.III',
    ...[...totals.keys()].filter((k) => k.startsWith('bs.')),
  ]) {
    const values = totals.get(key)
    if (!key.startsWith('bs.') && (values?.all ?? 0) !== cent(actual[key] ?? 0)) return missing()
    if (
      key.startsWith('bs.') &&
      Object.entries(actual).some(
        ([id, n]) => n && legacy.taxonomy.bilanzElement(id) === key && cent(n) !== values?.all
      )
    )
      return missing()
    if (values)
      columns.push({
        tag: key.startsWith('bs.') ? key : legacy.taxonomy.bilanzElement(key)!,
        values: {
          'gross.movements': null,
          'accDepr.addition': null,
          'accDepr.movements': null,
          revaluation: null,
          'accDepr.DeprPeriod.impairment': null,
          'accDepr.DeprPeriod.EStG7g_2': null,
          'accDepr.DeprPeriod.EStG6b_3': null,
          ...Object.fromEntries(Object.entries(values).map(([k, n]) => [k, n / 100])),
        },
      })
  }
  return columns
}

// Paths are relative to the HGB position, with intermediate totals in calculation order.
const equipment: Record<string, string> = {
  '0400': 'machinery',
  '0440': 'machinery',
  '0520': 'otherEquipm.passengerCars',
  '0540': 'otherEquipm.comVehicle',
  '0650': 'otherEquipm.office',
  '0670': 'otherEquipm.gwg',
  '0700': 'inConstrAdvPaym',
}
function detailSuffix(root: string, nr: string) {
  if (root === 'bs.ass.currAss.cashEquiv')
    return nr === '1600' ? 'cash' : /^18[0-5]0$/.test(nr) ? 'bank' : ''
  if (root === 'bs.eqLiab.liab.bank' && /^18[0-5]0$/.test(nr)) return 'other'
  if (root === 'bs.ass.fixAss.tan') return equipment[nr] ?? ''
  if (root.endsWith('.netSales')) {
    if (nr === '4400') return 'grossSales.generalRateVAT'
    if (nr === '4300') return 'grossSales.reducedRateVAT'
    if (nr === '4000') return 'grossSales.unknownVAT'
  }
  if (root === 'is.netIncome.regular.operatingTC.deprAmort' || root === 'ismi.netIncome.deprAmort') {
    if (nr === '6200') return 'fixAss.otherIntan'
    if (nr === '6220') return 'fixAss.tan.other'
    if (nr === '6221') return 'fixAss.tan.buildings'
    if (nr === '6260') return 'fixAss.tan.lowValueAs'
  }
  if (root === 'is.netIncome.regular.operatingTC.otherCost' || root === 'ismi.netIncome.otherCost') {
    if (nr === '6310') return 'leaseFix.misc'
    if (nr === '6815') return 'administration'
  }
  return ''
}

// Use the very same hierarchy for account balances and reconciliation.
// In MicroBilG the first child may belong to the regular is.* namespace.
function detailPath(root: string, nr: string): string[] {
  const suffix = detailSuffix(root, nr)
  if (!suffix) return []
  const tags: string[] = []
  let tag = root
  if (root.startsWith('ismi.')) {
    const sales = root.endsWith('.netSales')
    tag =
      'is.netIncome.regular.operatingTC.' +
      (sales ? 'grossTradingProfit.totalOutput.netSales' : root.split('.').at(-1))
    // Gross sales link directly to the abbreviated revenue position.
    if (!sales) tags.push(tag)
  }
  for (const part of suffix.split('.')) {
    tag += '.' + part
    tags.push(tag)
  }
  return tags
}

type AccountBalance = { nr: string; tag: string; amount: number; name: string }
export function details(
  rows: AccountBalance[],
  tax: ReturnType<typeof fiscal>,
  warnings: string[],
  errors: string[]
) {
  const values: Record<string, number> = {}
  const incomeCredits = new Set(
    ['GKV', 'UKV', 'KLEINST']
      .flatMap((m) => legacy.positions.guvSchema(m))
      .filter((p) => p.art === 'E')
      .map((p) => legacy.taxonomy.guvElement(p.id))
  )
  const incomplete = new Set(rows.filter((r) => !detailSuffix(r.tag, r.nr)).map((r) => r.tag))
  const accounts = rows.map((row) => {
    const credit = row.tag.startsWith('bs.eqLiab.')
      ? row.tag !== legacy.taxonomy.KAPITAL.nichtEingefordert
      : incomeCredits.has(row.tag)
    const amount = credit ? -row.amount : row.amount
    if (incomplete.has(row.tag)) return { ...row, amount }
    const tags = detailPath(row.tag, row.nr)
    for (const name of tags) values[name] = (cent(values[name] ?? 0) + cent(amount)) / 100
    const tag = tags.at(-1)!
    if (tag.endsWith('.unknownVAT') || tag.endsWith('.misc'))
      warnings.push('Kontozuordnung ' + row.nr + ' prüfen. Auffangposition ' + tag + ' verwendet.')
    return { ...row, amount, tag }
  })
  // Never infer the fiscal subposition from the only commercial account.
  // Aggregate per path even when opposing corrections cancel at the parent.
  const deltas = new Map<string, { side: (typeof tax.transfers)[number]['side']; cents: number }>()
  function allocate(
    side: (typeof tax.transfers)[number]['side'],
    root: string,
    nr: string,
    value: number
  ) {
    const candidates = rows.filter((r) => r.tag === root)
    const account = candidates.find((r) => r.nr === nr)
    const hasDetails = !incomplete.has(root) && candidates.length > 0
    if ((nr && !account) || (hasDetails && !nr)) {
      errors.push(
        'Überleitung prüfen. Passendes ' +
          (side === 'isChangeNetIncome' ? 'GuV-Konto' : 'Bilanzkonto') +
          ' für ' +
          root +
          ' angeben.'
      )
      return
    }
    if (!hasDetails || !account) return
    for (const name of detailPath(root, nr)) {
      if (!Object.hasOwn(values, name)) {
        errors.push('Überleitung auf diese Unterposition wird nicht unterstützt · ' + name)
        return
      }
      deltas.set(name, { side, cents: (deltas.get(name)?.cents ?? 0) + cent(value) })
    }
  }
  for (const change of tax.changes) {
    allocate(change.side, change.position, change.balanceAccount, change.amount)
    allocate('isChangeNetIncome', change.income, change.incomeAccount, change.incomeAmount)
  }
  for (const [tag, d] of deltas)
    if (d.cents) tax.transfers.push({ side: d.side, tag, value: d.cents / 100 })
  return { values, accounts }
}

// B.14.14. Check the non-zero positions after reconciliation. An account
// reference does not itself constitute an XBRL child fact.
export function missingTotals(
  result: Result,
  method: string,
  tax: ReturnType<typeof fiscal>,
  detail: Record<string, number>,
  assets: AssetColumn[],
  edition: string
) {
  const positions: Record<string, number> = { ...detail, ...tax.bvv }
  for (const side of [result.bilanz.aktiva, result.bilanz.passiva]) {
    for (const [id, value] of Object.entries(side)) {
      const tag = legacy.taxonomy.bilanzElement(id)
      if (tag && !(tag in positions)) positions[tag] = value
    }
  }
  for (const fact of legacy.taxonomy.guvFakten(
    method,
    legacy.positions.guvSchema(method),
    result.guv.werte
  ))
    positions[fact.el] = fact.wert
  for (const d of tax.transfers) positions[d.tag] = (cent(positions[d.tag] ?? 0) + cent(d.value)) / 100
  const missing = new Set<string>()
  const required = new Map(
    requiredTotals.filter(([, , ed]) => !ed || ed === edition).map(([name, links]) => [name, links])
  )
  const check = (values: Record<string, number>) => {
    const nonzero = Object.keys(values).filter((k) => values[k] !== 0)
    for (const key of nonzero) {
      const children = required.get(key)
      if (
        children !== undefined &&
        !children.split(' ').some((child) => values[child.startsWith('.') ? key + child : child])
      )
        missing.add(key)
    }
  }
  check(positions)
  for (const name of Object.keys(assets[0]?.values ?? {})) {
    check(Object.fromEntries(assets.map((column) => [column.tag, column.values[name] ?? 0])))
  }
  return [...missing]
}
