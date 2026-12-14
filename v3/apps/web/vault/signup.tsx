import { useEffect, useState } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import type { Call } from '../../../packages/vault/types.ts'
import type { Signup } from '../../hosting/signup.ts'
import { useTask } from './common.tsx'
const date = (v: number) =>
  new Date(v).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
export function Registration() {
  const [receipt, show] = useState<{ id: string; expires: number }>()
  const [secret, enter] = useState('')
  const [waiting, pending] = useState(false)
  const [result, display] = useState<{ domain: string; code: string }>()
  const { run, busy, error } = useTask()
  async function send(body: object) {
    const r = await fetch('/_signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
    })
    if (!r.ok)
      throw Error(
        r.status === 429
          ? 'Anfragelimit erreicht. Bitte später erneut versuchen.'
          : 'Code, Gültigkeit und ursprünglichen Internetanschluss prüfen.'
      )
    return r.json()
  }
  return (
    <main className="vk">
      <div className="vk-top">
        <div>
          <img src="./icon-192.png" alt="" />
          OpenBilanz
        </div>
      </div>
      <h1>Hosting beantragen</h1>
      <p>Pilotbetrieb für Beispieldaten · Keine automatische Zahlung</p>
      {result ? (
        <section className="vk-secret">
          <h2>Dein Zugang ist bereit</h2>
          <p>
            Sichere Adresse und Einmalcode jetzt getrennt. Der Abholcode ist verbraucht. Die neue
            Adresse kann einige Minuten benötigen.
          </p>
          <a
            href={'//' + result.domain + (location.port ? ':' + location.port : '') + '/'}
            target="_blank"
            rel="noopener noreferrer"
          >
            {result.domain}
          </a>
          <p>Einmalcode · 24 Stunden gültig</p>
          <code>{result.code}</code>
          <p>
            Öffne die Adresse am gleichen Anschluss, gib den Einmalcode ein und richte Passkey und
            Wiederherstellungsschlüssel ein.
          </p>
          <Button onClick={() => location.reload()}>Zugang ausblenden</Button>
        </section>
      ) : (
        <div className="vk-auth">
          <section>
            {!receipt ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  run(async () => {
                    const info = await send({ action: 'request', pilot: true })
                    enter(info.secret)
                    show({ id: info.id, expires: info.expires })
                    pending(true)
                  })
                }}
              >
                <h2>1. Anfrage stellen</h2>
                <p>
                  Du erhältst eine Anfragenummer für die Abstimmung mit dem Anbieter und einen privaten
                  Abholcode. Gib nur die Anfragenummer weiter.
                </p>
                <p>
                  Wir speichern deine öffentliche IP-Adresse und eine zufällige Kennung für maximal
                  sieben Tage in der Warteliste. Beim Einlösen wird diese IP als erste Zugangsregel der
                  Organisation übernommen. Sicherungskopien können länger bestehen.
                </p>
                <label className="check">
                  <input type="checkbox" required />
                  Ich verwende ausschließlich erfundene Testdaten.
                </label>
                <Button className="primary" type="submit" disabled={busy}>
                  Zugang beantragen
                </Button>
              </form>
            ) : (
              <div className="vk-secret">
                <h2>Anfrage eingegangen</h2>
                <p>Anfragenummer</p>
                <b>{receipt.id}</b>
                <p>Privater Abholcode</p>
                <code>{secret}</code>
                <p>
                  Jetzt sicher speichern. Gültig bis {date(receipt.expires)}. Nach dem Schließen ist der
                  Code hier nicht mehr sichtbar.
                </p>
              </div>
            )}
          </section>
          <section>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                run(async () => {
                  pending(false)
                  const result = await send({ action: 'collect', secret: secret.trim() })
                  if (result.pending) pending(true)
                  else {
                    display(result)
                    enter('')
                    show(undefined)
                  }
                })
              }}
            >
              <h2>2. Zugang abholen</h2>
              <p>
                Nach Freigabe am selben Internetanschluss einmalig abholen. Es wird keine E-Mail
                versendet.
              </p>
              <label>
                Abholcode
                <input
                  type="password"
                  autoComplete="off"
                  required
                  maxLength={43}
                  minLength={43}
                  readOnly={!!receipt}
                  value={secret}
                  onChange={(e) => {
                    enter(e.target.value)
                    pending(false)
                  }}
                />
              </label>
              <Button disabled={busy || !secret} type="submit">
                Zugang abholen
              </Button>
              {waiting && <p role="status">Die Freigabe steht noch aus.</p>}
            </form>
          </section>
        </div>
      )}
      {error}
    </main>
  )
}

export function Requests({ call, reload }: { call: Call; reload: () => Promise<void> }) {
  const [rows, set] = useState<Signup[] | null>(null)
  const { run, error, busy } = useTask()
  function refresh(args?: { id: string; approve: boolean }) {
    run(async () => {
      set(await call('reviewSignups', args))
      await reload()
    })
  }
  useEffect(() => {
    run(async () => set(await call('reviewSignups')))
  }, [])
  if (!rows) return error
  return (
    <section>
      <div className="row">
        <h2>Registrierungen ({rows.length})</h2>
        <Button disabled={busy} onClick={() => refresh()}>
          Anfragen aktualisieren
        </Button>
      </div>
      <p>
        Prüfe die Anfragenummer mit der Person. Nach der Zustimmung kann sie am ursprünglichen Anschluss
        einen kostenlosen Pilotzugang anlegen.
      </p>
      {rows.map((r) => (
        <div key={r.id} className="vk-transfer">
          <b>{r.id}</b>
          <p>
            {r.ip} · bis {date(r.expires)}
          </p>
          {r.approved ? (
            <p>Freigegeben · Abholung ausstehend</p>
          ) : (
            <Button disabled={busy} onClick={() => refresh({ id: r.id, approve: true })}>
              Pilotzugang freigeben
            </Button>
          )}
          <Button
            disabled={busy}
            onClick={() => {
              if (window.confirm('Anfrage endgültig entfernen?')) refresh({ id: r.id, approve: false })
            }}
          >
            {r.approved ? 'Freigabe zurückziehen' : 'Anfrage ablehnen'}
          </Button>
        </div>
      ))}
      {error}
    </section>
  )
}
