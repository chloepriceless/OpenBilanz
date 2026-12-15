import {
  rates,
  extraRates,
  monthly,
  priceLines,
  validTariff,
  companyRate,
  includedCompanies,
  includedUsers,
  defaultTariff,
  maxCompanies,
  maxUsers,
  soloMaxUsers,
  companyLabel,
  requestedTariff,
  type Tariff,
  type Tier,
} from '../../../packages/vault/tariff.ts'
import { StripeInvoices } from './invoices.tsx'
import { StripeCheckout } from './stripe.tsx'
import { useState } from 'react'
import { Button, download } from '../../../packages/ui/index.tsx'
import type { Customer, Call, Plan, TierRequest } from '../../../packages/vault/types.ts'
import { useTask } from './common.tsx'
const euros = (n: number) => (n / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })
export function BillingDrafts({ customers }: { customers: Customer[] }) {
  const [month, select] = useState(new Date().toISOString().slice(0, 7))
  const rows = customers.flatMap((c) =>
    (c.charges ?? [])
      .filter((r) => r.month === month)
      .map((r) => ({ ...r, domain: c.domain, paid: c.paidThrough >= month + '-01' }))
  )
  const csv = [
    'Zeitraum;Organisation;Cent;Kennzeichen;Zahlungsstand',
    ...rows.map((r) =>
      [r.month, r.domain, r.cents, 'Entwurf', r.paid ? 'Zahlung prüfen' : 'offen'].join(';')
    ),
  ]
  return (
    <details>
      <summary>Monatsabrechnung · Entwürfe</summary>
      <label>
        Zeitraum
        <input type="month" value={month} onChange={(e) => select(e.target.value)} />
      </label>
      <p>
        Aktive, registrierte Kunden mit offenem Zeitraum. Bei erstmaliger Erfassung gilt der volle
        Monatspreis. Teilmonate und spätere Änderungen vor der Rechnungsstellung prüfen.
      </p>
      {rows.map((r) => (
        <p key={r.domain}>
          {r.domain} · {euros(r.cents)} {r.paid && ' · Zahlung prüfen'}
        </p>
      ))}
      <b>
        {rows.length} Entwürfe · {euros(rows.reduce((sum, r) => sum + r.cents, 0))}
      </b>
      <p>Keine Rechnungsnummer, kein Versand und keine Abbuchung.</p>
      <Button
        disabled={!rows.length}
        onClick={() => download(csv.join('\r\n'), 'Hosting-' + month + '.csv', 'text/csv')}
      >
        Abrechnung als CSV
      </Button>
    </details>
  )
}
function Breakdown({ choice }: { choice: Tariff }) {
  return (
    <div className="vk-quote" aria-live="polite">
      {priceLines(choice).map(({ code, label, quantity, unit }) => (
        <div key={code}>
          <span>
            {label}
            {quantity > 1 ? ' · ' + quantity + ' × ' + euros(unit) : ''}
          </span>
          <span>{euros(quantity * unit)}</span>
        </div>
      ))}
      <b>{euros(monthly(choice))} netto / Monat</b>
    </div>
  )
}
function selection(tier: Tier, users: string, companies: string) {
  const count = (s: string) => (/^\d+$/.test(s) ? Number(s) : NaN)
  const t = {
    tier,
    users: count(users),
    ...(tier === 'Professional' ? { companies: count(companies) } : {}),
  }
  return validTariff(t) ? t : undefined
}
export function TariffPicker({
  onChange,
  initial,
}: {
  onChange: (t?: Tariff) => void
  initial: Tariff
}) {
  const [tier, choose] = useState(initial.tier)
  const [teamCount, fill] = useState(
    String(initial.tier === 'Solo' ? includedUsers.Business : initial.users)
  )
  const [soloCount, fillSolo] = useState(
    String(initial.tier === 'Solo' ? initial.users : includedUsers.Solo)
  )
  const count = tier === 'Solo' ? soloCount : teamCount
  const [companies, changeCompanies] = useState(
    String(
      initial.tier === 'Professional' && initial.companies !== undefined
        ? initial.companies
        : includedCompanies.Professional
    )
  )
  const choice = selection(tier, count, companies)
  const limit = tier === 'Solo' ? soloMaxUsers : maxUsers
  function change(t: Tier, n: string, c: string) {
    choose(t)
    if (t === 'Solo') fillSolo(n)
    else fill(n)
    changeCompanies(c)
    onChange(selection(t, n, c))
  }
  return (
    <>
      <label>
        Gewünschter Tarif
        <select
          value={tier}
          onChange={(e) =>
            change(e.target.value as Tier, e.target.value === 'Solo' ? soloCount : teamCount, companies)
          }
        >
          {Object.entries(rates).map(([t, cents]) => (
            <option key={t} value={t}>
              {t} · {euros(cents)}
            </option>
          ))}
        </select>
      </label>
      <div className="vk-counts">
        <label>
          Benutzer insgesamt
          <input
            type="number"
            min="1"
            max={limit}
            step="1"
            required
            value={count}
            onChange={(e) => change(tier, e.target.value, companies)}
          />
        </label>
        {tier === 'Professional' && (
          <label>
            Firmen insgesamt
            <input
              type="number"
              min="1"
              max={maxCompanies}
              step="1"
              required
              value={companies}
              onChange={(e) => change(tier, count, e.target.value)}
            />
          </label>
        )}
      </div>
      {tier === 'Solo' ? (
        <small>
          Eine Firma, maximal zwei Personen einschließlich Inhaber. Der zweite Zugang für die Verwaltung
          kostet {euros(extraRates.Solo)} netto pro Monat zusätzlich. Ab drei Personen passt Business.
        </small>
      ) : (
        <small>
          Inklusive {includedCompanies[tier]} Firmen und {includedUsers[tier]} Benutzer. Jeder weitere
          Benutzer kostet {euros(extraRates[tier])} netto pro Monat für alle Firmen zusammen.
          {tier === 'Professional' && (
            <> Jede weitere Firma kostet {euros(companyRate)} netto pro Monat.</>
          )}
        </small>
      )}
      <p>
        {tier === 'Professional'
          ? 'Lege je Firmenjahr fest, wer lesen, Entwürfe vorschlagen oder uneingeschränkt arbeiten darf.'
          : 'Alle im Team können in allen Firmen und Jahren arbeiten und freigeben. Individuelle Rechte gibt es bei Professional.'}{' '}
        Nur das erste Konto verwaltet die Teamzugänge.
      </p>
      {choice ? (
        <Breakdown choice={choice} />
      ) : (
        <p role="alert">
          1 bis {limit} Benutzer{tier === 'Professional' && ' und 1 bis ' + maxCompanies + ' Firmen'}{' '}
          angeben.
        </p>
      )}
    </>
  )
}
type Info = {
  plan: Plan
  request?: TierRequest
  sandbox?: boolean
  stripeTest?: Customer['stripeTest']
}
export function Subscription({ call, onReceipt }: { call: Call; onReceipt?: () => void }) {
  const [revision, reload] = useState(0)
  const { run, busy, error } = useTask()
  const [info, update] = useState<Info>()
  const [choice, set] = useState<Tariff | undefined>(defaultTariff)
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) return update(undefined)
        run(async () => {
          const current = await call<Info>('subscription')
          update(current)
          set(current.plan.tariff ?? defaultTariff)
        })
      }}
    >
      <summary>Hosting und Tarif</summary>
      {error}
      {info && (
        <>
          <p>Vereinbarter Monatspreis · {euros(info.plan.cents)}</p>
          {info.plan.tariff && (
            <p>
              {info.plan.tariff.tier} · {info.plan.tariff.users} Benutzer
              {companyLabel(info.plan.tariff)}
            </p>
          )}
          <p>
            Die monatlichen Nettopreise sind Richtwerte. Eine Anfrage ist unverbindlich. Der Anbieter
            erhält Tarif, gewünschte Benutzerzahl, bei Professional die Firmenzahl und die Kundendomain.
          </p>
          {info.request ? (
            <>
              <p role="status">Angefragt · {info.request.name}</p>
              {info.request.users && (
                <>
                  <p>
                    {info.request.users} Benutzer{companyLabel(requestedTariff(info.request))}
                  </p>
                  {validTariff(requestedTariff(info.request)) ? (
                    <Breakdown choice={requestedTariff(info.request)} />
                  ) : (
                    <p>
                      Solo umfasst maximal zwei Personen. Ziehe die frühere Anfrage zurück und wähle für
                      ein größeres Team Business.
                    </p>
                  )}
                </>
              )}
            </>
          ) : (
            <TariffPicker
              key={JSON.stringify(info.plan.tariff)}
              initial={choice ?? defaultTariff}
              onChange={set}
            />
          )}
          <Button
            disabled={busy || (!info.request && (!choice || !validTariff(choice)))}
            onClick={() =>
              run(async () => {
                const next = await call<Info>('requestTier', info.request ? { tier: 'cancel' } : choice)
                update({ ...next, sandbox: info.sandbox, stripeTest: info.stripeTest })
                if (!next.request) set(next.plan.tariff ?? defaultTariff)
              })
            }
          >
            {info.request ? 'Anfrage zurückziehen' : 'Tarifwechsel anfragen'}
          </Button>
          {info.sandbox && !onReceipt && <StripeInvoices call={call} key={revision} />}
          {info.sandbox && (
            <StripeCheckout
              call={call}
              initial={info.stripeTest}
              onReceipt={onReceipt ?? (() => reload((v) => v + 1))}
              choice={info.request ? requestedTariff(info.request) : choice}
            />
          )}
        </>
      )}
    </details>
  )
}
