import { useState, type ReactNode } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import { monthly, validTariff, companyLabel, type Tariff } from '../../../packages/vault/tariff.ts'
import type { Call, StripeTestStatus } from '../../../packages/vault/types.ts'
import { useTask } from './common.tsx'

const labels = {
  preparing: 'Sitzung wird vorbereitet',
  open: 'Checkout offen',
  processing: 'Zahlung wird geprüft',
  paid: 'Testzahlung bestätigt',
  overdue: 'Zahlung ausstehend',
  canceling: 'Kündigung vorgemerkt',
  ended: 'Abo beendet',
  expired: 'Sitzung abgelaufen',
} satisfies Record<StripeTestStatus['status'], string>

export function StripeSummary({ value }: { value: StripeTestStatus }) {
  return (
    <small>
      Stripe-Test · {value.tariff.tier} · {labels[value.status]} ·{' '}
      {new Date(value.checked).toLocaleString('de-DE')}
    </small>
  )
}

export function StripeSetup({
  call,
  portal,
}: {
  call: Call
  portal: (initial?: StripeTestStatus) => ReactNode
}) {
  const { busy, run, error } = useTask()
  type Setup = { enabled: boolean; portal?: boolean; summary?: StripeTestStatus }
  const [setup, set] = useState<Setup>()
  const enabled = setup?.enabled
  const [checked, verify] = useState(false)
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open)
          run(async () => {
            verify(false)
            set(await call<Setup>('stripeSetup'))
          })
        else set(undefined)
      }}
    >
      <summary>Stripe · Testumgebung</summary>
      <p>Der Test verändert weder Verträge noch Zahlungsstände. Echte Abbuchungen sind deaktiviert.</p>
      {enabled === false && (
        <p>
          Keine Konfiguration hinterlegt. Für den Test werden ein Stripe-Testschlüssel, sieben
          Preis-IDs, ein Webhook-Geheimnis und eine Liste freigegebener Testkonten benötigt.
        </p>
      )}
      {enabled && (
        <>
          <p>
            Dieser Test ist unabhängig von den Kundenverträgen. Freigegebene Inhaberkonten können
            zusätzlich im eigenen Tresor unter „Hosting und Tarif“ testen.
          </p>
          <Button
            disabled={busy}
            onClick={() =>
              run(async () => {
                verify(false)
                await call('stripeCatalog')
                verify(true)
              })
            }
          >
            Sieben Testpreise prüfen
          </Button>
          {checked && (
            <p role="status">Alle sieben monatlichen Testpreise stimmen mit den Tarifen überein.</p>
          )}
        </>
      )}
      {setup?.portal && portal(setup.summary)}
      <a
        href="https://github.com/chloepriceless/OpenBilanz/blob/main/v3/HOSTING.md#stripe-testbetrieb"
        target="_blank"
        rel="noreferrer"
      >
        Einrichtung und Testablauf
      </a>
      {error}
    </details>
  )
}

type Result = { summary: StripeTestStatus; url?: string }
export function StripeCheckout({
  call,
  initial,
  choice,
  onReceipt,
}: {
  call: Call
  initial?: StripeTestStatus
  onReceipt?: () => void
  choice?: Tariff
}) {
  const { busy, run, error } = useTask()
  const [result, display] = useState<Result | undefined>(initial ? { summary: initial } : undefined)
  const status = result?.summary.status
  const current = status && status !== 'expired' && status !== 'ended'
  const plan = current ? result?.summary.tariff : choice
  const start = !current || status === 'preparing'
  function check(create: boolean) {
    run(async () => {
      display(result ? { summary: result.summary } : undefined)
      const next = await call<Result>(create ? 'stripeCheckout' : 'stripeRefresh', create ? plan : {})
      if (next.url && !next.url.startsWith('https://checkout.stripe.com/'))
        throw Error('Ungültiger Checkout-Link.')
      display(next)
      if (!next.url) onReceipt?.()
    })
  }
  return (
    <section className="vk-stripe">
      <h3>Stripe · Testzahlung</h3>
      <p>
        Nur Testdaten verwenden. Es entsteht kein kostenpflichtiger Vertrag. Stripe erhält die
        Preispositionen und eine zufällige Kennung.
      </p>
      {result && (
        <div role="status">
          <StripeSummary value={result.summary} />
        </div>
      )}
      {plan && validTariff(plan) && (
        <p>
          <b>
            {plan.tier} · {plan.users} Benutzer{companyLabel(plan)}
          </b>
          <br />
          {(monthly(plan) / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })} netto
          pro Monat im Test
        </p>
      )}
      {start && (
        <Button disabled={busy || !plan || !validTariff(plan)} onClick={() => check(true)}>
          {status === 'preparing' ? 'Test erneut versuchen' : 'Test-Checkout vorbereiten'}
        </Button>
      )}
      {result?.url && status === 'open' && (
        <p>
          <a href={result.url} target="_blank" rel="noopener noreferrer">
            Testzahlung bei Stripe öffnen ↗
          </a>
        </p>
      )}
      {current && status !== 'preparing' && (
        <Button disabled={busy} onClick={() => check(false)}>
          Teststatus aktualisieren
        </Button>
      )}
      {status === 'open' && (
        <Button
          disabled={busy}
          onClick={() =>
            run(async () => {
              if (
                window.confirm(
                  'Diesen offenen Test-Checkout bei Stripe beenden? Der Link wird ungültig.'
                )
              )
                display(await call<Result>('stripeExpire', { checked: result?.summary.checked }))
            })
          }
        >
          Test-Checkout beenden
        </Button>
      )}
      {busy && <p role="status">Stripe wird abgefragt …</p>}
      {error}
    </section>
  )
}
