import { useEffect, useState } from 'react'
import { FileDown, RefreshCw } from 'lucide-react'
import type { Call, TestInvoice } from '../../../packages/vault/types.ts'
import { Button, money } from '../../../packages/ui/index.tsx'
import { useTask } from './common.tsx'
const date = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
const labels = { open: 'Offen', paid: 'Bezahlt', void: 'Storniert', uncollectible: 'Uneinbringlich' }
export function StripeInvoices({ call }: { call: Call }) {
  const { busy, run, error } = useTask()
  const [rows, update] = useState<TestInvoice[]>()
  function refresh() {
    run(async () => update(await call<TestInvoice[]>('stripeInvoices')))
  }
  useEffect(refresh, [])
  return (
    <section className="vk-receipts">
      <div className="row">
        <h2>Rechnungen</h2>
        <Button disabled={busy} onClick={refresh} aria-label="Rechnungen aktualisieren">
          <RefreshCw />
          Aktualisieren
        </Button>
      </div>
      <p>
        Stripe-Testbetrieb · Diese Belege haben keine Auswirkung auf deinen Hostingvertrag. Es wurde
        kein echtes Geld abgebucht.
      </p>
      {error}
      {busy && <p role="status">Rechnungen werden abgerufen …</p>}
      {rows?.length === 0 && <p>Noch keine Testrechnung vorhanden.</p>}
      {rows?.map((row) => (
        <article key={row.number}>
          <div className="vk-receipt-top">
            <div>
              <small>
                {row.shared ? 'Freigegebene Testrechnung aus dem Anbieterportal' : 'Testrechnung'} ·{' '}
                {date(row.issued)}
              </small>
              <h3>
                {row.tier ?? 'Hosting'} · {row.number}
              </h3>
            </div>
            <span className="pill">
              {labels[row.status]}
              {row.paidAt ? ' am ' + date(row.paidAt) : ''}
            </span>
          </div>
          <div className="vk-receipt-bottom">
            <dl>
              <div>
                <dt>Netto</dt>
                <dd>{money(row.subtotal)}</dd>
              </div>
              <div>
                <dt>Steuer</dt>
                <dd>{money(row.total - row.subtotal)}</dd>
              </div>
              <div>
                <dt>Gesamt</dt>
                <dd>{money(row.total)}</dd>
              </div>
            </dl>
            {row.pdf && (
              <a
                className="btn"
                aria-label={'PDF öffnen · ' + row.number}
                href={row.pdf}
                target="_blank"
                rel="noopener noreferrer"
              >
                <FileDown />
                PDF öffnen
              </a>
            )}
          </div>
        </article>
      ))}
    </section>
  )
}
