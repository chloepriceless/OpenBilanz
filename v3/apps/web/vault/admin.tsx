import {
  rates,
  defaultTariff,
  monthly,
  validTariff,
  requestedTariff,
  companyLabel,
  type Tariff,
} from '../../../packages/vault/tariff.ts'
import { StripeInvoices } from './invoices.tsx'
import { StripeSetup, StripeSummary, StripeCheckout } from './stripe.tsx'
import { Requests } from './signup.tsx'
import { CustomerSetup } from './customer-setup.tsx'
import { BillingDrafts, TariffPicker } from './subscription.tsx'
import { useEffect, useState } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import type { Customer, Plan, Ticket } from '../../../packages/vault/types.ts'
import type { Login } from './client.ts'
import { Ranges, lines } from './networks.tsx'
import { Reports } from './support.tsx'
import { Devices, Secret, useTask } from './common.tsx'
const euros = (c: number) =>
  new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(c / 100)
function PortalCheckout({ call, initial }: { call: Login['call']; initial?: Customer['stripeTest'] }) {
  const [revision, reload] = useState(0)
  const [choice, choose] = useState<Tariff | undefined>(initial?.tariff ?? defaultTariff)
  return (
    <section>
      <h3>Eigenen Tarif testen</h3>
      <TariffPicker initial={initial?.tariff ?? defaultTariff} onChange={choose} />
      <StripeCheckout
        call={call}
        choice={choice}
        initial={initial}
        onReceipt={() => reload((v) => v + 1)}
      />
      <StripeInvoices call={call} key={revision} />
    </section>
  )
}
export function Admin({ login, lock }: { login: Login; lock: () => void }) {
  const { call } = login
  const [ranges, change] = useState('')
  const [customers, set] = useState<Customer[]>([])
  const [tickets, show] = useState<Ticket[]>([])
  const [invite, give] = useState<{ domain: string; code: string }>()
  const [manual, setManual] = useState(false)
  const [selected, select] = useState<Customer>()
  const [price, cost] = useState((rates.Business / 100).toFixed(2))
  const [tariff, apply] = useState<Tariff>()
  const [editorId, resetEditor] = useState(0)
  const [choice, pick] = useState<Tariff>()
  const [until, date] = useState('')
  const [query, filter] = useState('')
  const [confirm, verify] = useState('')
  const { run, error, busy } = useTask()
  async function reload() {
    set(await call('customers'))
    show(await call('tickets'))
  }
  useEffect(() => {
    run(reload)
  }, [])
  const plan = (status: Plan['status']): Plan => ({
    tariff,
    cents: Math.round(Number(price) * 100),
    paidThrough: until,
    status,
  })
  function edit(c?: Customer) {
    give(undefined)
    setManual(false)
    resetEditor((n) => n + 1)
    select(c)
    apply(c ? c.tariff : defaultTariff)
    pick(c?.request ? requestedTariff(c.request) : (c?.tariff ?? defaultTariff))
    change('')
    verify('')
    cost(c ? (c.cents / 100).toFixed(2) : (rates.Business / 100).toFixed(2))
    date(c?.paidThrough ?? '')
  }
  const active = customers.filter((c) => c.status === 'active')
  const today = new Date().toISOString().slice(0, 10)
  return (
    <>
      <div className="vk-title">
        <div>
          <small>ANBIETER</small>
          <h1>Kundenverwaltung</h1>
        </div>
        <Button
          aria-expanded={manual}
          onClick={() => {
            edit()
            setManual(!manual)
          }}
        >
          {manual ? 'Manuelle Anlage schließen' : 'Kunde manuell anlegen'}
        </Button>
      </div>
      <div className="vk-stats">
        <div>
          Aktive Kunden<b>{active.length}</b>
        </div>
        <div>
          Monatliche Tarife<b>{euros(active.reduce((sum, c) => sum + c.cents, 0))}</b>
        </div>
        <div>
          Zahlung prüfen<b>{active.filter((c) => c.cents > 0 && c.paidThrough < today).length}</b>
        </div>
      </div>
      <Requests call={call} reload={reload} />
      <div className="vk-grid">
        <section>
          <BillingDrafts customers={customers} />
          <StripeSetup
            call={call}
            portal={(initial) => <PortalCheckout call={call} initial={initial} />}
          />
          <div className="row">
            <h2>Organisationen</h2>
            <Button disabled={busy} onClick={() => run(reload)}>
              Kunden aktualisieren
            </Button>
          </div>
          {customers.some((c) => c.signupName) && (
            <small>Freiwillige Namen sind ungeprüft und werden sieben Tage angezeigt.</small>
          )}
          <input
            placeholder="Name oder Subdomain suchen"
            aria-label="Name oder Subdomain suchen"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
          {customers.length === 0 && (
            <p>Noch keine Kunden angelegt. Beim Anlegen erhält jeder Kunde eine eigene Subdomain.</p>
          )}
          {customers
            .filter((c) =>
              [c.domain, c.signupName].some((value) =>
                value?.toLowerCase().includes(query.trim().toLowerCase())
              )
            )
            .map((c) => (
              <button className="vk-company" key={c.domain} onClick={() => edit(c)}>
                {c.signupName && (
                  <b>
                    <bdi>{c.signupName}</bdi>
                  </b>
                )}
                <b>{c.domain}</b>
                {c.stripeTest && <StripeSummary value={c.stripeTest} />}
                {c.request && <span>Tarifanfrage · {c.request.name}</span>}
                <small>
                  {euros(c.cents)} / Monat · {(c.bytes / 1048576).toFixed(2)} MB
                </small>
                <span>
                  {c.status === 'paused'
                    ? 'Pausiert'
                    : !c.cents
                      ? 'Kostenfrei'
                      : c.paidThrough < today
                        ? 'Zahlung offen'
                        : 'Bezahlt bis ' + c.paidThrough}
                </span>
              </button>
            ))}
        </section>
        <div>
          {(manual || selected || invite) && (
            <section>
              <h2>{selected ? 'Vertrag bearbeiten' : 'Kunde anlegen'}</h2>
              {selected && <p>{selected.domain}</p>}
              {selected?.request && (
                <div className="vk-transfer">
                  <b>
                    Anfrage · {selected.request.name}
                    {selected.request.users && ' · ' + selected.request.users + ' Benutzer'}
                    {companyLabel(requestedTariff(selected.request))}
                  </b>
                  <p>Konditionen mit dem Kunden abstimmen und den Vertrag unten separat speichern.</p>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await call('resolveRequest', {
                          domain: selected.domain,
                          requested: selected.request!.requested,
                        })
                        edit()
                        await reload()
                      })
                    }
                  >
                    Anfrage abschließen
                  </Button>
                </div>
              )}
              <details key={editorId}>
                <summary>Tarif berechnen</summary>
                <TariffPicker initial={choice ?? defaultTariff} onChange={pick} />
                <Button
                  disabled={!choice || !validTariff(choice)}
                  onClick={() => {
                    if (!choice || !validTariff(choice)) return
                    cost((monthly(choice) / 100).toFixed(2))
                    apply(choice)
                  }}
                >
                  Tarif übernehmen
                </Button>
              </details>
              {tariff && (
                <p>
                  {tariff.tier} · {tariff.users} Benutzer{companyLabel(tariff)}
                  {selected &&
                    tariff === selected.tariff &&
                    (!validTariff(tariff) || selected.cents !== monthly(tariff)) && (
                      <small>
                        {' '}
                        · Vereinbarter Preis bleibt erhalten. Für die neue Staffel „Tarif übernehmen“
                        wählen.
                      </small>
                    )}
                </p>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  run(async () => {
                    if (selected)
                      await call('billing', { domain: selected.domain, plan: plan(selected.status) })
                    else {
                      give(await call('create', { plan: plan('active'), rules: lines(ranges) }))
                      change('')
                    }
                    select(undefined)
                    verify('')
                    await reload()
                  })
                }}
              >
                <label>
                  Monatspreis in Euro
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100000"
                    required
                    value={price}
                    onChange={(e) => {
                      apply(undefined)
                      cost(e.target.value)
                    }}
                  />
                </label>
                <label>
                  Bezahlt bis
                  <input type="date" value={until} onChange={(e) => date(e.target.value)} />
                </label>
                {!selected && (
                  <>
                    <h3>Erster Netzwerkzugang</h3>
                    <p>
                      Trage die vom Kunden bestätigte öffentliche IP, das Firmennetz oder den eigenen
                      DynDNS-Namen des Kunden ein. Der Inhaber verwaltet die Freigaben nach der
                      Anmeldung selbst.
                    </p>
                    <Ranges text={ranges} update={change} />
                  </>
                )}
                <Button
                  disabled={busy || (!selected && !lines(ranges).length)}
                  className="primary"
                  type="submit"
                >
                  {selected ? 'Vertrag speichern' : 'Kunde anlegen'}
                </Button>
              </form>
              <p>Der Zahlungsstand wird manuell gepflegt. Es erfolgt keine Abbuchung.</p>
              {selected && (
                <>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const status = selected.status === 'active' ? 'paused' : 'active'
                        if (!window.confirm('Vertragsstatus für ' + selected.domain + ' ändern?'))
                          return
                        await call('billing', {
                          domain: selected.domain,
                          plan: {
                            tariff: selected.tariff,
                            cents: selected.cents,
                            paidThrough: selected.paidThrough,
                            status,
                          },
                        })
                        edit()
                        await reload()
                      })
                    }
                  >
                    {selected.status === 'active' ? 'Zugang pausieren' : 'Wieder aktivieren'}
                  </Button>
                  {selected.status === 'active' ? (
                    <Button
                      onClick={() =>
                        run(async () => {
                          if (
                            window.confirm(
                              'Neuen Einmalcode für den Inhaber ausstellen? Bei der Einlösung werden bisherige Passkeys ersetzt.'
                            )
                          )
                            give(await call('resetOwner', { domain: selected.domain }))
                        })
                      }
                    >
                      Neuen Einmalcode ausstellen
                    </Button>
                  ) : (
                    <details>
                      <summary>Kundendaten löschen</summary>
                      <p>
                        Alle gespeicherten Arbeitsstände und Konten werden gelöscht. Die Subdomain zur
                        Bestätigung eingeben.
                      </p>
                      <input
                        aria-label="Subdomain bestätigen"
                        value={confirm}
                        onChange={(e) => verify(e.target.value)}
                      />
                      <Button
                        disabled={confirm !== selected.domain || busy}
                        onClick={() =>
                          run(async () => {
                            await call('remove', { domain: selected.domain, confirm })
                            edit()
                            await reload()
                          })
                        }
                      >
                        Endgültig löschen
                      </Button>
                    </details>
                  )}
                </>
              )}
              {invite && (
                <p>
                  Der erste Aufruf ist nach Einrichtung des HTTPS-Zertifikats aus dem freigegebenen Netz
                  möglich.
                </p>
              )}
              {invite && (
                <Secret
                  title={invite.domain + (location.port ? ':' + location.port : '')}
                  code={invite.code}
                  clear={() => give(undefined)}
                />
              )}
              <CustomerSetup
                key={invite?.domain ?? selected?.domain}
                customer={customers.find((c) => c.domain === (invite?.domain ?? selected?.domain))}
                call={call}
              />
              {error}
            </section>
          )}
          {!manual && !selected && !invite && error}
          <Reports admin call={call} tickets={tickets} org={login.org} reload={reload} />
          <Devices login={login} lock={lock} />
        </div>
      </div>
    </>
  )
}
