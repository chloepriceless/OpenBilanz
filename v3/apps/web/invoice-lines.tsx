import { isSmallBusiness } from '../../packages/accounting/company.ts'
import { useState } from 'react'
import {
  TravelFields,
  parseTravel,
  travelInput,
  MaterialCalculator,
  type TravelInput,
} from './pricing.tsx'
import {
  tripCost,
  discountRate,
  discountLine,
  listPrice,
  matchGroup,
} from '../../packages/invoices/pricing.ts'
import { Distance } from './distance.tsx'
import { CartImport } from './cart-import.tsx'
import { measures, numberText } from './articles.tsx'
import { Plus, Trash2, ArrowUp, ArrowDown, Copy, ShoppingCart } from 'lucide-react'
import { cents, invoiceLine, type State } from '../../packages/core/schema.ts'
import {
  unitEUR,
  linePrice,
  totals,
  laborSummary,
  travelNet,
  lineLabel,
  lineNet,
  units,
  lineUnit,
  hoursOf,
  type Line,
} from '../../packages/invoices/ledger.ts'
import { Button, money } from '../../packages/ui/index.tsx'
import { categories } from '../../packages/invoices/tax.ts'
export const newLine = () => ({
  text: '',
  quantity: '1',
  unit: '',
  rate: '',
  sku: '',
  measure: 'C62' as NonNullable<Line['measure']>,
})
export type Input = ReturnType<typeof newLine> & {
  groupId?: string
  source?: number
  cost?: string
  rebate?: string
  labor?: boolean
  minutes?: number
  category?: Line['category']
  exemption?: string
  workedOn?: string
  travel?: TravelInput
}
export function inputLine(l: Line): Input {
  return {
    text: l.text,
    quantity: numberText(l.quantity),
    rebate: numberText((l.discount?.bps ?? 0) / 100),
    unit: numberText(l.discount ? listPrice(l.discount) / 10000 : unitEUR(l)),
    rate: String(l.rate),
    sku: l.sku ?? '',
    measure: l.measure ?? 'C62',
    labor: l.labor,
    minutes: l.minutes,
    category: l.category,
    exemption: l.exemption,
    workedOn: l.workedOn,
    travel: l.travel ? travelInput(l.travel) : undefined,
  }
}
export function TaxFields({
  category,
  exemption,
  change,
}: {
  category?: Line['category']
  exemption?: string
  change: (v: { category?: Line['category']; exemption?: string }) => void
}) {
  return (
    <div className="pair">
      <label>
        Steuerkategorie
        <select
          required
          name="category"
          value={category ?? ''}
          onChange={(e) => {
            const next = (e.target.value || undefined) as Line['category']
            // A reason belongs to its category. Switching drops it instead of keeping a stale text.
            change({ category: next, exemption: next === category ? exemption : undefined })
          }}
        >
          <option value="">Bitte wählen</option>
          {(['Z', 'E', 'AE', 'K', 'G', 'O'] as const).map((k) => (
            <option key={k} value={k}>
              {categories[k].label}
            </option>
          ))}
        </select>
      </label>
      <label>
        {category === 'E'
          ? 'Befreiungsvorschrift'
          : category
            ? 'Zusätzlicher Hinweis (optional, ergänzt den Pflichttext)'
            : 'Hinweis auf der Rechnung'}
        <input
          name="exemption"
          maxLength={200}
          required={category === 'E'}
          placeholder={category === 'E' ? 'z. B. Steuerfrei nach § 4 Nr. 14 UStG' : ''}
          value={exemption ?? ''}
          onChange={(e) => change({ category, exemption: e.target.value })}
        />
        {category && category !== 'E' && <small>Pflichttext: {categories[category].text}</small>}
      </label>
    </div>
  )
}
function Labor({ lines }: { lines: Line[] }) {
  const work = laborSummary(lines)
  const driving = travelNet(lines)
  if (!work.hours && !driving) return null
  return (
    <div className="note">
      {!!work.hours && (
        <b>
          Arbeitszeit · {numberText(work.hours)} Std. · {money(work.net)} netto
        </b>
      )}
      {!!driving && <b>Anfahrt · {money(driving)} netto</b>}
      <small>Material und Sonstiges · {money(totals(lines)!.net - work.net - driving)} netto</small>
    </div>
  )
}
type Contact = State['contacts'][number]
type Discount = Contact['discount']
function rebate(r: Input, d: Discount) {
  return r.rebate ?? numberText((d && (!r.labor || d.labor) ? d.bps : 0) / 100)
}
import { decimalInput } from '../../packages/core/schema.ts'
export function parseLines(lines: Input[], discount?: Discount, outgoing = true, small = false) {
  if (!lines.length) return null
  try {
    const items = lines.map((raw) => {
      const r = { ...raw, unit: decimalInput(raw.unit), quantity: decimalInput(raw.quantity) }
      const travel = r.travel ? parseTravel(r.travel) : undefined
      if (r.travel && !travel) throw Error('Anfahrt prüfen')
      const bps = outgoing && !travel ? discountRate(rebate(r, discount)) : 0
      const precise =
        !travel && !r.labor && /^\d+[,\.]\d{3,4}$/.test(r.unit.trim())
          ? Math.round(Number(r.unit.replace(',', '.')) * 10000)
          : undefined
      const listCents = travel
        ? tripCost(travel).total
        : precise !== undefined
          ? Math.round(precise / 100)
          : cents(r.unit)
      const quantity = /^\d+([.,]\d{1,3})?$/.test(r.quantity.trim())
        ? Number(r.quantity.replace(',', '.'))
        : NaN
      const rate = small && outgoing ? 0 : r.rate === '' ? NaN : Number(r.rate)
      // Outgoing lines without VAT name their category and reason (§ 14 Abs. 4 Nr. 8 UStG).
      const free = outgoing && !small && rate === 0
      return invoiceLine.parse({
        // Exact minutes stay only while the hours shown still belong to them.
        minutes:
          r.labor && r.measure === 'HUR' && r.minutes && hoursOf(r.minutes) === quantity
            ? r.minutes
            : undefined,
        travel,
        text: r.text,
        labor: r.labor || undefined,
        workedOn: r.workedOn || undefined,
        quantity,
        sku: r.sku.trim() || undefined,
        measure: r.measure,
        // The discount keeps the precise list price and rounds only the line total.
        ...(bps
          ? discountLine(precise ?? listCents * 100, bps)
          : { unitCents: listCents, unitTenThousandths: precise }),
        rate,
        ...(free ? { category: r.category, exemption: r.exemption?.trim() || undefined } : {}),
      })
    })
    const result = totals(items)
    return result ? { ...result, items } : null
  } catch {
    return null
  }
}
export function LineEditor({
  lines,
  change,
  s,
  cart,
  show,
  outgoing,
  customer,
  destination,
  costs = false,
  defaultRate,
}: {
  s: State
  defaultRate?: number
  costs?: boolean
  cart: boolean
  show: (v: boolean) => void
  outgoing: boolean
  customer?: Contact
  destination?: Contact['address']
  lines: Input[]
  change: (v: Input[]) => void
}) {
  const to = destination ?? customer?.address
  const discount = outgoing ? customer?.discount : undefined
  const result = parseLines(lines, discount, outgoing, isSmallBusiness(s))
  const { articles } = s
  const [expanded, expand] = useState<number[]>([])
  const [query, search] = useState(''),
    [picker, pick] = useState(false)
  const blank =
    lines.length === 1 &&
    !lines[0].travel &&
    !lines[0].labor &&
    !lines[0].text &&
    !lines[0].unit &&
    !lines[0].rate &&
    !lines[0].sku &&
    lines[0].quantity === '1'
  const capacity = 100 - lines.length + (blank ? 1 : 0)
  const fresh = () => ({ ...newLine(), rate: String(defaultRate ?? '') })
  function append(items: Input[]) {
    if (defaultRate !== undefined)
      items = items.map((r) => (r.rate ? r : { ...r, rate: String(defaultRate) }))
    change([...(blank ? [] : lines), ...items])
    show(false)
    pick(false)
    search('')
  }
  function move(i: number, to: number) {
    const next = lines.slice()
    next.splice(to, 0, ...next.splice(i, 1))
    expand(expanded.map((k) => (k === i ? to : k === to ? i : k)))
    change(next)
  }
  const matches = articles.filter(
    (a) =>
      !a.archived &&
      [a.name, a.sku, a.text].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  )
  return (
    <>
      {discount && (
        <small className="note">
          Kundenrabatt · {numberText(discount.bps / 100)} % auf neue Materialpositionen
          {discount.labor ? ' und Arbeitszeit' : ''}. Die Anfahrt bleibt ausgenommen. Du kannst den
          Rabatt je Position ändern.
        </small>
      )}
      <div className="tools line-tools">
        <b className="line-count">Positionen · {lines.length}</b>
        <Button
          disabled={!capacity}
          onClick={() => append([{ ...newLine(), measure: 'HUR', labor: true }])}
        >
          <Plus />
          Arbeitszeit hinzufügen
        </Button>
        {outgoing && (
          <Button
            disabled={!capacity}
            onClick={() =>
              append([
                {
                  ...newLine(),
                  text: 'Anfahrt',
                  rate: String(defaultRate ?? s.pricing?.rate ?? ''),
                  travel: travelInput(s.pricing?.travel),
                },
              ])
            }
          >
            <Plus />
            Anfahrt hinzufügen
          </Button>
        )}
        {!lines.length && <Button onClick={() => change([fresh()])}>Einzelpositionen erfassen</Button>}
        <Button
          disabled={!capacity}
          aria-pressed={picker}
          onClick={() => {
            pick(!picker)
            show(false)
          }}
        >
          <Plus />
          Artikel oder Vorlage
        </Button>
        <Button
          aria-pressed={cart}
          onClick={() => {
            show(!cart)
            pick(false)
          }}
        >
          <ShoppingCart />
          Warenkorb oder Rechnung importieren
        </Button>
      </div>
      {picker && (
        <div className="stack article-chooser">
          <input
            type="search"
            aria-label="Artikel oder Vorlage suchen"
            placeholder="Name, Nummer oder Rechnungstext"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {!matches.length && (
            <small>
              Keine Treffer. Unter Rechnungen → Artikel kannst du Artikel und Vorlagen anlegen.
            </small>
          )}
          {matches.map((a) => (
            <button
              type="button"
              className="listline"
              key={a.id}
              onClick={() =>
                append([
                  {
                    text: a.text,
                    quantity: numberText(a.quantity),
                    cost: a.purchaseCents ? numberText(a.purchaseCents / 100) : undefined,
                    sku: a.sku ?? '',
                    unit: a.unitCents ? numberText(a.unitCents / 100) : '',
                    rate: String(a.rate ?? ''),
                    measure: a.measure ?? 'C62',
                    labor: a.measure === 'HUR',
                  },
                ])
              }
            >
              <span>
                {a.name}
                <small>
                  {a.sku} · {a.kind}
                </small>
              </span>
              <b>{a.unitCents ? money(a.unitCents) : 'Preis offen'}</b>
            </button>
          ))}
        </div>
      )}
      {cart && (
        <CartImport
          key={String(outgoing)}
          s={s}
          outgoing={outgoing}
          discountBps={discount?.bps}
          capacity={capacity}
          lines={lines}
          update={change}
          insert={append}
          close={() => show(false)}
        />
      )}
      {lines.map((r, i) => {
        const group =
          outgoing && !r.labor && !r.travel
            ? matchGroup(s.pricing?.groups ?? [], r.sku, s.articles)
            : undefined
        const priced =
          result?.items[i] ?? parseLines([r], discount, outgoing, isSmallBusiness(s))?.items[0]
        const compact = !r.travel && !r.labor
        const details = expanded.includes(i)
        function field(key: 'text' | 'quantity' | 'unit' | 'rate', title: string) {
          if (key === 'text' && compact)
            return (
              <label className="line-description">
                {title}
                <textarea
                  aria-label={title}
                  rows={1}
                  required
                  value={r.text}
                  title={r.text}
                  onChange={(e) =>
                    change(lines.map((x, j) => (i === j ? { ...x, text: e.target.value } : x)))
                  }
                />
              </label>
            )
          return (
            <label>
              {title}
              <input
                required
                value={r[key]}
                inputMode={key === 'text' ? 'text' : 'decimal'}
                onChange={(e) =>
                  change(lines.map((x, j) => (i === j ? { ...x, [key]: e.target.value } : x)))
                }
              />
            </label>
          )
        }
        return (
          <div
            key={i}
            className={
              'line-editor' + (compact ? ' compact-position' : '') + (details ? ' expanded' : '')
            }
          >
            <div className="row">
              <b>
                {r.travel ? 'Anfahrt' : r.labor ? 'Arbeitszeit' : 'Position'} {i + 1}
              </b>
              <div className="tools">
                {compact && (
                  <Button
                    className="position-toggle"
                    aria-expanded={details}
                    aria-label={'Position ' + (i + 1) + ' Details'}
                    onClick={() => expand(details ? expanded.filter((k) => k !== i) : [...expanded, i])}
                  >
                    {details ? 'Weniger' : 'Details'}
                  </Button>
                )}
                <Button
                  disabled={!i}
                  aria-label={'Position ' + (i + 1) + ' nach oben'}
                  onClick={() => move(i, i - 1)}
                >
                  <ArrowUp />
                </Button>
                <Button
                  disabled={i === lines.length - 1}
                  aria-label={'Position ' + (i + 1) + ' nach unten'}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDown />
                </Button>
                <Button
                  disabled={lines.length >= 100}
                  aria-label={'Position ' + (i + 1) + ' kopieren'}
                  onClick={() => {
                    expand(expanded.map((k) => (k > i ? k + 1 : k)))
                    change([
                      ...lines.slice(0, i + 1),
                      { ...r, source: undefined },
                      ...lines.slice(i + 1),
                    ])
                  }}
                >
                  <Copy />
                </Button>
                <Button
                  aria-label={'Position ' + (i + 1) + ' entfernen'}
                  onClick={() => {
                    expand(expanded.filter((k) => k !== i).map((k) => (k > i ? k - 1 : k)))
                    change(lines.filter((_, j) => i !== j))
                  }}
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
            {compact && (
              <div className="position-net">
                <small>Netto</small>
                <b>{priced ? money(lineNet(priced)) : 'Offen'}</b>
              </div>
            )}
            {r.travel ? (
              <div className="stack">
                {field('text', 'Bezeichnung der Anfahrt')}
                <div className="pair">
                  {field('quantity', 'Anzahl Einsätze')}
                  {outgoing && isSmallBusiness(s) ? (
                    <small>§ 19 UStG</small>
                  ) : (
                    field('rate', 'USt Anfahrt (%)')
                  )}
                </div>
                <Distance
                  key={JSON.stringify([s.stationery?.address, to])}
                  from={s.stationery?.address}
                  to={to}
                  apply={(v) =>
                    change(
                      lines.map((x, j) =>
                        i === j && r.travel ? { ...r, travel: { ...r.travel, ...v } } : x
                      )
                    )
                  }
                />
                <TravelFields
                  value={r.travel}
                  visits={r.quantity}
                  change={(travel) => change(lines.map((x, j) => (i === j ? { ...r, travel } : x)))}
                />
                <small>
                  Die Vorgaben für neue Anfahrten findest du unter Rechnungen → Kalkulation.
                </small>
              </div>
            ) : (
              <>
                <div className="pair line-identity">
                  <label>
                    Artikelnummer (optional)
                    <input
                      maxLength={80}
                      value={r.sku}
                      onChange={(e) =>
                        change(lines.map((x, j) => (j === i ? { ...r, sku: e.target.value } : x)))
                      }
                    />
                  </label>
                  <label>
                    Einheit
                    <select
                      value={r.measure}
                      onChange={(e) =>
                        change(
                          lines.map((x, j) =>
                            j === i
                              ? {
                                  ...r,
                                  measure: e.target.value as Input['measure'],
                                  labor: e.target.value === 'HUR',
                                  workedOn: undefined,
                                }
                              : x
                          )
                        )
                      }
                    >
                      {measures}
                    </select>
                  </label>
                </div>
                {r.measure === 'HUR' && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!r.labor}
                      onChange={(e) =>
                        change(
                          lines.map((x, j) =>
                            i === j ? { ...r, labor: e.target.checked, workedOn: undefined } : x
                          )
                        )
                      }
                    />
                    Als Arbeitszeit ausweisen
                  </label>
                )}
                {r.labor && (
                  <label>
                    Arbeitstag (optional)
                    <input
                      type="date"
                      value={r.workedOn ?? ''}
                      onChange={(e) =>
                        change(lines.map((x, j) => (i === j ? { ...r, workedOn: e.target.value } : x)))
                      }
                    />
                  </label>
                )}
                {field('text', r.labor ? 'Tätigkeit' : 'Bezeichnung')}
                {(r.text.includes('{{') || r.text.includes('}}')) && (
                  <small>Platzhalter im Rechnungstext ersetzen.</small>
                )}
                <div className="line-inputs">
                  {field('quantity', r.labor ? 'Stunden' : 'Menge')}
                  {field('unit', r.labor ? 'Stundensatz netto (€)' : 'Einzelpreis netto (€)')}
                  {outgoing && isSmallBusiness(s) ? <small>§ 19 UStG</small> : field('rate', 'USt (%)')}
                </div>
                {compact && (
                  <small className="position-ref">
                    {[
                      r.sku,
                      units[r.measure],
                      priced?.discount
                        ? numberText(priced.discount.bps / 100) +
                          ' % Rabatt · ' +
                          linePrice(priced) +
                          ' je Einheit'
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                )}
                {outgoing && (
                  <div className="pair rebate-row">
                    <label>
                      Rabatt (%)
                      <input
                        inputMode="decimal"
                        value={rebate(r, discount)}
                        onChange={(e) =>
                          change(lines.map((x, j) => (i === j ? { ...r, rebate: e.target.value } : x)))
                        }
                      />
                    </label>
                    <div>
                      {priced && (
                        <>
                          <small>
                            {priced.discount ? 'Nach Rabatt je Einheit' : 'Je Einheit netto'}
                          </small>
                          <b>{linePrice(priced)}</b>
                        </>
                      )}
                      {r.rebate !== undefined && (
                        <Button
                          onClick={() =>
                            change(lines.map((x, j) => (i === j ? { ...r, rebate: undefined } : x)))
                          }
                        >
                          Vorgabe nutzen
                        </Button>
                      )}
                    </div>
                  </div>
                )}
                {group && (
                  <small>
                    Warengruppe · {group.name} ·{' '}
                    {group.rule.method === 'margin' ? 'Marge' : 'Aufschlag'}{' '}
                    {numberText(group.rule.bps / 100)} %
                  </small>
                )}
                {outgoing && !r.labor && (
                  <MaterialCalculator
                    key={i + '-' + r.sku}
                    defaults={
                      s.pricing && { ...s.pricing, material: group?.rule ?? s.pricing.material }
                    }
                    apply={(unit, cost) =>
                      change(lines.map((x, j) => (i === j ? { ...r, unit, cost } : x)))
                    }
                  />
                )}
              </>
            )}
            {outgoing && !isSmallBusiness(s) && r.rate.trim() === '0' && (
              <TaxFields
                category={r.category}
                exemption={r.exemption}
                change={(v) => change(lines.map((x, j) => (i === j ? { ...r, ...v } : x)))}
              />
            )}
            {costs && (
              <label className="job-cost">
                {r.labor
                  ? 'Interne Kosten je Stunde (€)'
                  : r.travel
                    ? 'Interne Kosten je Einsatz (€)'
                    : 'EK netto je Einheit (€)'}
                <input
                  inputMode="decimal"
                  placeholder="Noch offen"
                  value={r.cost ?? ''}
                  onChange={(e) =>
                    change(lines.map((x, j) => (i === j ? { ...r, cost: e.target.value } : x)))
                  }
                />
              </label>
            )}
          </div>
        )
      })}
      {!!lines.length && (
        <>
          <Button disabled={lines.length >= 100} onClick={() => change([...lines, fresh()])}>
            <Plus />
            Position hinzufügen
          </Button>
          {result ? (
            <div className="sheet-total" aria-live="polite">
              <Labor lines={result.items} />
              <small>
                {outgoing && isSmallBusiness(s) ? (
                  'Steuerbefreiung nach § 19 UStG'
                ) : (
                  <>
                    Netto {money(result.net)} · USt {money(result.tax)}
                  </>
                )}
              </small>
              <strong>Gesamt · {money(result.gross)}</strong>
            </div>
          ) : (
            <small>
              Platzhalter ersetzen, Menge mit bis zu drei Nachkommastellen, Nettopreis und ganzen
              Steuersatz eingeben. Rabatt zwischen 0 und 99,99 % prüfen.
            </small>
          )}
        </>
      )}
    </>
  )
}
export function LineSummary({ lines }: { lines: Line[] }) {
  return (
    <details>
      <summary>
        {lines.length} {lines.length === 1 ? 'Position' : 'Positionen'} anzeigen
      </summary>
      {lines.map((l, i) => (
        <div className="listline" key={i}>
          <span>
            {lineLabel(l)}
            <small>
              {numberText(l.quantity)} {lineUnit(l)} × {linePrice(l)} · {l.rate} % USt
            </small>
          </span>
          <b>{money(lineNet(l))} netto</b>
        </div>
      ))}
      <small>
        Netto {money(totals(lines)!.net)} · USt {money(totals(lines)!.tax)}
      </small>
      <Labor lines={lines} />
    </details>
  )
}
