import { useState } from 'react'
import { Calculator, Car } from 'lucide-react'
import { Button, money } from '../../packages/ui/index.tsx'
import {
  material,
  pricing,
  travel,
  tripCost,
  saleCents,
  type Material,
  type Pricing,
  type Travel,
} from '../../packages/invoices/pricing.ts'
import { id, type State } from '../../packages/core/schema.ts'
import { errorText } from './letters.tsx'
import type { Save } from './forms.tsx'

const decimal = (n: number) => String(n).replace('.', ',')
function scaled(input: string, places: number) {
  const value = input.trim().replace(',', '.')
  if (!value) return 0
  if (!/^\d+(?:\.\d+)?$/.test(value) || (value.split('.')[1]?.length ?? 0) > places) return NaN
  return Math.round(Number(value) * 10 ** places)
}

export function materialInput(m?: Material) {
  return {
    method: m?.method ?? ('markup' as Material['method']),
    percent: m ? decimal(m.bps / 100) : '',
  }
}
type MarginInput = ReturnType<typeof materialInput>
export function parseRule(v: MarginInput) {
  if (!v.percent.trim()) return undefined
  return material.safeParse({ method: v.method, bps: scaled(v.percent, 2) }).data
}
export function MaterialFields({
  value,
  change,
  disabled = false,
}: {
  value: MarginInput
  change: (v: MarginInput) => void
  disabled?: boolean
}) {
  const margin = value.method === 'margin'
  return (
    <>
      <div className="pair">
        <label>
          Preiskalkulation
          <select
            disabled={disabled}
            value={value.method}
            onChange={(e) => change({ ...value, method: e.target.value as Material['method'] })}
          >
            <option value="markup">Aufschlag auf Einkaufspreis</option>
            <option value="margin">Marge vom Verkaufspreis</option>
          </select>
        </label>
        <label>
          {margin ? 'Marge in %' : 'Aufschlag in %'}
          <input
            inputMode="decimal"
            disabled={disabled}
            placeholder="VK offen"
            value={value.percent}
            onChange={(e) => change({ ...value, percent: e.target.value })}
          />
        </label>
      </div>
      {value.percent && !parseRule(value) ? (
        <small role="alert">
          {margin
            ? 'Marge von 0 bis 99,99 % eingeben.'
            : 'Aufschlag von 0 bis 9.999,99 % ohne Tausenderpunkt eingeben.'}
        </small>
      ) : null}
    </>
  )
}
export function MaterialCalculator({
  defaults,
  apply,
}: {
  defaults?: Pricing
  apply: (price: string, cost: string) => void
}) {
  const [open, toggle] = useState(false)
  const [value, set] = useState(() => materialInput(defaults?.material)),
    [purchase, enter] = useState('')
  const m = parseRule(value),
    cost = scaled(purchase, 2)
  const price = m ? saleCents(cost / 100, m) : null
  return (
    <details className="material-helper" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Verkaufspreis kalkulieren</summary>
      {open && (
        <div className="stack">
          <label>
            Einkaufspreis netto (€)
            <input inputMode="decimal" value={purchase} onChange={(e) => enter(e.target.value)} />
          </label>
          <MaterialFields value={value} change={set} />
          {price ? (
            <>
              <small>Differenz netto · {money(price - cost)} je Einheit</small>
              <Button onClick={() => apply(decimal(price / 100), decimal(cost / 100))}>
                {money(price)} netto übernehmen
              </Button>
            </>
          ) : (
            <small>
              Gib Einkaufspreis und Prozentsatz ein. Prüfe den Verkaufspreis vor der Übernahme.
            </small>
          )}
        </div>
      )}
    </details>
  )
}

const places = {
  oneWayMeters: 3,
  oneWayMinutes: 0,
  people: 0,
  baseCents: 2,
  kmCents: 2,
  includedMeters: 3,
  hourlyCents: 2,
  minimumCents: 2,
  extrasCents: 2,
}
type Field = keyof typeof places
export type TravelInput = Record<Field, string> & { roundTrip: boolean }
const keys = Object.keys(places) as Field[]
export function travelInput(t?: Travel): TravelInput {
  const v = Object.fromEntries(
    keys.map((k) => [k, t?.[k] ? decimal(t[k] / 10 ** places[k]) : k === 'people' ? '1' : ''])
  ) as Record<Field, string>
  return { ...v, roundTrip: t?.roundTrip ?? true }
}
export function parseTravel(t: TravelInput) {
  return travel.safeParse({
    ...Object.fromEntries(keys.map((k) => [k, scaled(t[k], places[k])])),
    roundTrip: t.roundTrip,
  }).data
}

export function TravelFields({
  value,
  change,
  visits = '1',
  setting = false,
}: {
  value: TravelInput
  change: (t: TravelInput) => void
  visits?: string
  setting?: boolean
}) {
  const data = parseTravel(value)
  const count = scaled(visits, 0)
  const validCount = count >= 1 && count <= 1000
  function input(k: Field, label: string) {
    return (
      <label>
        {label}
        <input
          value={value[k]}
          inputMode={places[k] ? 'decimal' : 'numeric'}
          placeholder="0"
          onChange={(e) => change({ ...value, [k]: e.target.value })}
        />
      </label>
    )
  }
  const fee = data && tripCost(data)
  return (
    <div className="stack travel-fields">
      <div className="pair">
        {input('oneWayMeters', 'Einfache Strecke (km)')}
        {input('oneWayMinutes', 'Fahrzeit je Strecke (Min.)')}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={value.roundTrip}
          onChange={(e) => change({ ...value, roundTrip: e.target.checked })}
        />
        Hin- und Rückfahrt berechnen
      </label>
      <div className="pair">
        {input('baseCents', 'Grundpreis je Einsatz (€)')}
        {input('minimumCents', 'Mindestpreis je Einsatz (€)')}
      </div>
      <div className="pair">
        {input('kmCents', 'Preis pro km (€)')}
        {input('includedMeters', 'Freikilometer je Einsatz')}
      </div>
      <div className="pair">
        {input('hourlyCents', 'Fahrzeit je Person (€/Std.)')}
        {input('people', 'Personen')}
      </div>
      {input('extrasCents', 'Parken, Maut und weitere Kosten je Einsatz (€)')}
      <small>
        Alle Preise netto. Leere Kostenfelder zählen als 0. Der Mindestpreis gilt vor Parken und Maut.
        Die Personenzahl zählt nur für die Fahrzeit.
      </small>
      {!validCount && <small role="alert">1 bis 1.000 ganze Einsätze angeben.</small>}
      {!fee || !data ? (
        <p role="alert">
          Eingaben prüfen. Nur positive Werte oder 0, bis zu drei Nachkommastellen für km, ganze Minuten
          und 1 bis 100 Personen.
        </p>
      ) : (
        <div className="price-preview" aria-live="polite">
          <div>
            <b>Je Einsatz</b>
            <b>{money(fee.total)}</b>
          </div>
          <div>
            <span>Grundpreis</span>
            <span>{money(data.baseCents)}</span>
          </div>
          <div>
            <span>
              {decimal(fee.distance / 1000)} km · davon {decimal(fee.billed / 1000)} km berechnet
            </span>
            <span>{money(fee.mileage)}</span>
          </div>
          <div>
            <span>
              {fee.minutes} Min. × {data.people} Pers.
            </span>
            <span>{money(fee.time)}</span>
          </div>
          {fee.minimumExtra > 0 && (
            <div>
              <span>Auf Mindestpreis ergänzt</span>
              <span>{money(fee.minimumExtra)}</span>
            </div>
          )}
          {data.extrasCents > 0 && (
            <div>
              <span>Nebenkosten</span>
              <span>{money(data.extrasCents)}</span>
            </div>
          )}
          {validCount && (
            <div>
              <strong>
                {count} {count === 1 ? 'Einsatz' : 'Einsätze'} netto
              </strong>
              <strong>{money(fee.total * count)}</strong>
            </div>
          )}
          {!setting && !fee.total && (
            <small>Mindestens einen Preis oder eine Pauschale eintragen.</small>
          )}
          {validCount && fee.total * count > 100_000_000_000 && (
            <small role="alert">Betragsgrenze überschritten.</small>
          )}
        </div>
      )}
    </div>
  )
}

export function PricingSettings({ s, save, approve }: { s: State; save: Save; approve: boolean }) {
  const [rule, set] = useState(() => materialInput(s.pricing?.material))
  const [rows, editGroups] = useState(() =>
    (s.pricing?.groups ?? []).map((g) => ({
      id: g.id,
      name: g.name,
      prefix: g.prefix ?? '',
      rule: materialInput(g.rule),
    }))
  )
  function edit(index: number, fields: Partial<(typeof rows)[number]>) {
    editGroups(rows.map((g, i) => (index === i ? { ...g, ...fields } : g)))
  }
  const [trip, change] = useState(() => travelInput(s.pricing?.travel))
  const [rate, tax] = useState(String(s.pricing?.rate ?? ''))
  const [example, enter] = useState('80')
  const [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const m = parseRule(rule),
    cost = scaled(example, 2),
    vk = m ? saleCents(cost / 100, m) : null
  const travelData = parseTravel(trip)
  const parsed = pricing.safeParse({
    groups: rows.length
      ? rows.map((g) => ({ ...g, prefix: g.prefix.trim() || undefined, rule: parseRule(g.rule) }))
      : undefined,
    material: m,
    travel: travelData,
    rate: rate === '' ? undefined : scaled(rate, 0),
  })
  const valid =
    parsed.success &&
    (!rule.percent || !!m) &&
    !!travelData &&
    tripCost(travelData).total <= 100_000_000_000
  return (
    <form
      className="stack pricing-settings"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!valid || !parsed.success || !approve || busy) return
        wait(true)
        warn('')
        try {
          await save({ type: 'pricing', payload: parsed.data })
        } catch (e) {
          warn(errorText(e))
        } finally {
          wait(false)
        }
      }}
    >
      <div className="row">
        <div>
          <h2>Preise und Anfahrt</h2>
          <small>
            Vorgaben für {s.company} · Für neue Positionen in Angeboten und Kundenrechnungen.
          </small>
        </div>
        {approve && (
          <Button type="submit" className="primary" disabled={!valid || busy}>
            Kalkulation speichern
          </Button>
        )}
      </div>
      <fieldset disabled={!approve || busy} className="pricing-grid">
        <section className="stack">
          <div className="tools">
            <Calculator />
            <h3>Material</h3>
          </div>
          <MaterialFields value={rule} change={set} />
          <small>
            Marge bezieht sich auf den Nettoverkaufspreis, Aufschlag auf den Einkaufspreis. Bei 80 €
            Einkauf ergeben 20 % Marge 100 € Verkauf und 20 % Aufschlag 96 €.
          </small>
          <small>
            Ohne Prozentsatz bleibt der Preis beim Import offen. Mit 0 % übernimmst du den
            Einkaufspreis. Beim Import kannst du die Vorgabe ändern.
          </small>
          <label>
            Beispiel-Einkaufspreis netto (€)
            <input inputMode="decimal" value={example} onChange={(e) => enter(e.target.value)} />
          </label>
          {vk && (
            <div className="price-preview" aria-live="polite">
              <div>
                <span>Einkauf</span>
                <b>{money(cost)}</b>
              </div>
              <div>
                <span>Differenz</span>
                <b>{money(vk - cost)}</b>
              </div>
              <div>
                <strong>Verkauf netto</strong>
                <strong>{money(vk)}</strong>
              </div>
            </div>
          )}
          <small>
            Der Beispielpreis wird nicht gespeichert. Auf Kundendokumenten erscheinen nur die
            Verkaufspreise.
          </small>
          <div className="row">
            <h3>Warengruppen</h3>
            <Button
              disabled={rows.length >= 50}
              onClick={() =>
                editGroups([
                  ...rows,
                  { id: id(), name: '', prefix: '', rule: { method: 'margin', percent: '' } },
                ])
              }
            >
              Gruppe hinzufügen
            </Button>
          </div>
          <small>
            Pro Warengruppe gilt ein eigener Prozentsatz. Der Import prüft zuerst die Artikelnummer im
            Stamm, dann das längste passende Präfix. Ohne Treffer gilt die allgemeine Vorgabe.
          </small>
          {rows.map((g, i) => {
            const used = s.articles.filter((a) => a.groupId === g.id).length
            return (
              <div key={g.id} className="stack group-editor">
                <div className="pair">
                  <label>
                    Warengruppe
                    <input
                      required
                      maxLength={64}
                      value={g.name}
                      placeholder="z. B. Ventile"
                      onChange={(e) => edit(i, { name: e.target.value })}
                    />
                  </label>
                  <label>
                    Artikelpräfix (optional)
                    <input
                      maxLength={40}
                      value={g.prefix}
                      placeholder="z. B. V-"
                      onChange={(e) => edit(i, { prefix: e.target.value })}
                    />
                  </label>
                </div>
                <MaterialFields value={g.rule} change={(rule) => edit(i, { rule })} />
                <div className="row">
                  <small>
                    {used
                      ? used + ' Artikel zugeordnet · vor dem Entfernen lösen'
                      : 'Keine festen Zuordnungen'}
                  </small>
                  <Button
                    disabled={!!used}
                    onClick={() => editGroups(rows.filter((x) => x.id !== g.id))}
                  >
                    Gruppe entfernen
                  </Button>
                </div>
              </div>
            )
          })}
          {!parsed.success && parsed.error.issues.some((e) => e.path[0] === 'groups') && (
            <small role="alert">
              Je Gruppe Name und Prozentsatz angeben. Namen und Präfixe dürfen nur einmal vorkommen.
            </small>
          )}
        </section>
        <section className="stack">
          <div className="tools">
            <Car />
            <h3>Anfahrt</h3>
          </div>
          <small>
            Für eine Pauschale genügt der Grundpreis. Strecke, Fahrzeit und Nebenkosten kannst du pro
            Auftrag ändern.
          </small>
          <label>
            USt Anfahrt (%)
            <input
              inputMode="numeric"
              placeholder="Offen"
              value={rate}
              onChange={(e) => tax(e.target.value)}
            />
          </label>
          {rate !== '' && !(scaled(rate, 0) >= 0 && scaled(rate, 0) <= 100) && (
            <small role="alert">Ganzen Steuersatz von 0 bis 100 angeben.</small>
          )}
          <TravelFields setting value={trip} change={change} />
        </section>
      </fieldset>
      {approve && (
        <Button className="primary price-save-bottom" type="submit" disabled={!valid || busy}>
          Kalkulation speichern
        </Button>
      )}
      {!approve && <small>Für Änderungen ist eine Freigabeberechtigung erforderlich.</small>}
      {error && <p role="alert">{error}</p>}
    </form>
  )
}
