import { useEffect, useState } from 'react'
import type { Call, Plan } from '../../../packages/vault/types.ts'
import { companyLabel } from '../../../packages/vault/tariff.ts'
import { Button, money } from '../../../packages/ui/index.tsx'
import { OwnerMail } from './owner-mail.tsx'
import { Subscription } from './subscription.tsx'
import { StripeInvoices } from './invoices.tsx'
import { useTask } from './common.tsx'
export default function Billing({ call }: { call: Call }) {
  const [data, set] = useState<{ plan: Plan; sandbox?: boolean }>()
  const { run, busy, error } = useTask()
  const [version, refresh] = useState(0)
  function load() {
    run(async () => set(await call('subscription')))
  }
  useEffect(load, [])
  const plan = data?.plan
  return (
    <div className="vk vk-billing">
      {busy && <p role="status">Vertrag wird geladen …</p>}
      {error && (
        <>
          {error}
          <Button onClick={load}>Erneut versuchen</Button>
        </>
      )}
      {plan && (
        <>
          <section className="vk-contract">
            <div>
              <small>Aktueller Hostingvertrag</small>
              <h2>{plan.tariff?.tier ?? (plan.cents ? 'Individueller Tarif' : 'Kostenloser Pilot')}</h2>
              {plan.tariff && (
                <span>
                  {plan.tariff.users} Benutzer{companyLabel(plan.tariff)}
                </span>
              )}
            </div>
            <div>
              <small>Monatspreis netto</small>
              <h2>{money(plan.cents)}</h2>
            </div>
            <div>
              <small>Zahlungsstand</small>
              <h2>
                {!plan.cents
                  ? 'Kostenfrei'
                  : plan.paidThrough
                    ? 'Bezahlt bis ' +
                      new Date(plan.paidThrough + 'T12:00:00').toLocaleDateString('de-DE')
                    : 'Keine Zahlung erfasst'}
              </h2>
            </div>
          </section>
          {data.sandbox ? (
            <StripeInvoices key={version} call={call} />
          ) : (
            <section>
              <h2>Rechnungen</h2>
              <p>Für diesen Zugang sind keine Rechnungen hinterlegt.</p>
            </section>
          )}
          <OwnerMail call={call} />
          <Subscription call={call} onReceipt={() => refresh((v) => v + 1)} />
        </>
      )}
    </div>
  )
}
