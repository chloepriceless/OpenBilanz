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
type Info = { plan: Plan; request?: TierRequest }
export function Subscription({ call }: { call: Call }) {
  const { run, busy, error } = useTask()
  const [info, update] = useState<Info>()
  const [tier, set] = useState('Business')
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) run(async () => update(await call<Info>('subscription')))
      }}
    >
      <summary>Hosting und Tarif</summary>
      {error}
      {info && (
        <>
          <p>Vereinbarter Monatspreis · {euros(info.plan.cents)}</p>
          <p>
            Eine Anfrage ist unverbindlich. Der Anbieter erhält nur die gewünschte Tarifbezeichnung und
            die Kundendomain.
          </p>
          {info.request ? (
            <p role="status">Angefragt · {info.request.name}</p>
          ) : (
            <label>
              Gewünschter Tarif
              <select value={tier} onChange={(e) => set(e.target.value)}>
                {['Solo', 'Business', 'Professional'].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          )}
          <Button
            disabled={busy}
            onClick={() =>
              run(async () =>
                update(await call<Info>('requestTier', { tier: info.request ? 'cancel' : tier }))
              )
            }
          >
            {info.request ? 'Anfrage zurückziehen' : 'Tarifwechsel anfragen'}
          </Button>
        </>
      )}
    </details>
  )
}
