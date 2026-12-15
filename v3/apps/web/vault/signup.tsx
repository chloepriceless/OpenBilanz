import { useEffect, useState } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import type { Call } from '../../../packages/vault/types.ts'
import type { Signup } from '../../hosting/signup.ts'
import { useTask } from './common.tsx'
const date = (v: number) =>
  new Date(v).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
export function Registration() {
  const direct = !!document.querySelector('meta[name="ob-vault"][data-direct]')
  const mail = !!document.querySelector('meta[name="ob-vault"][data-email]')
  const [requested, mark] = useState(false)
  const [receipt, show] = useState<{ id: string; expires: number }>()
  const [secret, enter] = useState('')
  const [status, update] = useState<{ approved: boolean; expires: number }>()
  const [result, display] = useState<{ domain: string; code: string }>()
  const { run, busy, error } = useTask()
  async function send(
    body:
      | { action: 'request' | 'register'; name?: string; email?: string }
      | { action: 'status' | 'collect'; secret: string }
  ) {
    const r = await fetch('/_signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
    })
    if (r.status === 400 && 'name' in body)
      throw Error('Bitte prüfe Name und E-Mail-Adresse oder lass die optionalen Felder leer.')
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
      <h1>Für Hosting registrieren</h1>
      <p>
        Das Hosting ist im Pilotbetrieb kostenlos.{' '}
        {direct
          ? 'Dein Zugang wird sofort freigeschaltet.'
          : 'Wir prüfen jede Registrierung persönlich.'}
      </p>
      {result ? (
        <section className="vk-secret">
          <h2>Dein Zugang ist bereit</h2>
          <p>
            Sichere Adresse und Einmalcode jetzt getrennt. Der Code wird nur hier angezeigt. Die neue
            Adresse kann einige Minuten benötigen.
          </p>
          <a
            href={'//' + result.domain + (location.port ? ':' + location.port : '') + '/'}
            target="_blank"
            rel="noopener noreferrer"
          >
            {result.domain}
          </a>
          {requested && (
            <p>
              Der Anmeldelink wurde zum Versand vorgemerkt. Bestätige deine E-Mail-Adresse nach der
              Anmeldung unter „Abrechnung“. Sichere den Einmalcode jetzt separat.
            </p>
          )}
          <p>Einmalcode · 24 Stunden gültig</p>
          <code>{result.code}</code>
          <p>
            Öffne die Adresse am gleichen Anschluss, gib den Einmalcode ein und richte Passkey und
            Wiederherstellungsschlüssel ein.
          </p>
          <Button onClick={() => location.reload()}>Zugang ausblenden</Button>
        </section>
      ) : (
        <div className="vk-grid">
          <section>
            {!receipt ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = new FormData(e.currentTarget)
                  const name = String(form.get('name') ?? '').trim()
                  const email = String(form.get('email') ?? '').trim()
                  run(async () => {
                    if (direct) {
                      mark(!!email)
                      display(
                        await send({
                          action: 'register',
                          name: name || undefined,
                          email: email || undefined,
                        })
                      )
                      return
                    }
                    const info = await send({ action: 'request', name: name || undefined })
                    enter(info.secret)
                    show({ id: info.id, expires: info.expires })
                    update({ approved: false, expires: info.expires })
                  })
                }}
              >
                <h2>Neu registrieren</h2>
                <p>
                  {direct
                    ? 'Du erhältst sofort deine eigene Kundenadresse und einen Einmalcode für den ersten Passkey.'
                    : 'Du brauchst keine Einladung. Speichere den privaten Abholcode, um hier später deinen Zugang abzuholen.'}
                </p>
                <label>
                  Name (optional)
                  <input
                    name="name"
                    autoComplete="name"
                    maxLength={100}
                    placeholder="Dein Name oder Firmenname"
                    aria-describedby="signup-name-hint"
                  />
                </label>
                <small id="signup-name-hint">
                  {direct
                    ? 'Der Name ist im Anbieterportal sieben Tage bei deiner Kundenadresse sichtbar.'
                    : 'Der Name hilft uns, deine Anfrage im Anbieterportal zuzuordnen.'}
                </small>
                {mail && direct && (
                  <>
                    <label>
                      E-Mail für Anmeldelink (optional)
                      <input name="email" type="email" autoComplete="email" maxLength={254} />
                    </label>
                    <small>
                      SMTP2GO versendet deine Kundenadresse und einen Bestätigungscode. Der Einmalcode
                      für den Passkey bleibt hier. Unbestätigte E-Mail-Adressen löschen wir nach rund
                      einem Tag.
                    </small>
                  </>
                )}
                {direct ? (
                  <p>
                    Wir schalten deine aktuelle öffentliche IP-Adresse für den Zugang frei. Zum Schutz
                    vor Missbrauch speichern wir die Registrierungsdaten sieben Tage. Sicherungen können
                    länger bestehen.
                  </p>
                ) : (
                  <p>
                    Dein Name, deine öffentliche IP-Adresse und die Registrierungsnummer stehen bis zur
                    Abholung oder Ablehnung in der Warteliste, höchstens sieben Tage. Sicherungen können
                    länger bestehen. Bei der Abholung übernehmen wir die IP als erste Zugangsregel.
                  </p>
                )}
                <Button className="primary" type="submit" disabled={busy}>
                  Jetzt registrieren
                </Button>
              </form>
            ) : (
              <div className="vk-secret">
                <h2>Registrierung eingegangen</h2>
                <p>Registrierungsnummer</p>
                <b>{receipt.id}</b>
                <p>Privater Abholcode</p>
                <code>{secret}</code>
                <p>
                  Speichere den Abholcode jetzt sicher. Nach dem Schließen kannst du ihn hier nicht mehr
                  sehen. Bei Rückfragen gib nur die Registrierungsnummer weiter.
                </p>
              </div>
            )}
          </section>
          {direct ? (
            <section>
              <h2>So startest du</h2>
              <ol>
                <li>Speichere die Kundenadresse und den Einmalcode getrennt.</li>
                <li>Öffne die Adresse am selben Internetanschluss innerhalb von 24 Stunden.</li>
                <li>
                  Richte deinen Passkey ein und sichere den Wiederherstellungsschlüssel getrennt vom
                  Gerät.
                </li>
              </ol>
              <details>
                <summary>Du hast schon einen Abholcode?</summary>
                <p>
                  Frühere Registrierungen kannst du innerhalb von sieben Tagen mit der ursprünglichen
                  IP-Adresse direkt abschließen.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    run(async () => {
                      const value = await send({ action: 'collect', secret: secret.trim() })
                      if (value.pending) throw Error('Bitte lade die Seite neu.')
                      display(value)
                      enter('')
                    })
                  }}
                >
                  <label>
                    Abholcode
                    <input
                      type="password"
                      autoComplete="off"
                      required
                      maxLength={43}
                      minLength={43}
                      value={secret}
                      onChange={(e) => enter(e.target.value)}
                    />
                  </label>
                  <Button type="submit" disabled={busy || !secret}>
                    Zugang abholen
                  </Button>
                </form>
              </details>
            </section>
          ) : (
            <section>
              <h2>{receipt ? 'Deine Freischaltung' : 'Schon registriert?'}</h2>
              <p>
                Prüfe den Status innerhalb von sieben Tagen ab Registrierung mit derselben öffentlichen
                IP. Es kommt keine E-Mail.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  run(async () => {
                    update(undefined)
                    update(await send({ action: 'status', secret: secret.trim() }))
                  })
                }}
              >
                {!receipt && (
                  <label>
                    Abholcode
                    <input
                      type="password"
                      autoComplete="off"
                      required
                      maxLength={43}
                      minLength={43}
                      value={secret}
                      onChange={(e) => {
                        enter(e.target.value)
                        update(undefined)
                      }}
                    />
                  </label>
                )}
                <Button disabled={busy || !secret} type="submit">
                  Status prüfen
                </Button>
              </form>
              {status && (
                <div className="vk-transfer" role="status">
                  <b>{status.approved ? 'Freigeschaltet' : 'Freischaltung ausstehend'}</b>
                  <p>
                    {status.approved
                      ? 'Du kannst jetzt deine Kundenadresse und den Einmalcode für den Passkey abholen. Der Abholcode ist danach verbraucht.'
                      : 'Der Anbieter prüft deine Registrierung. Du kannst den Status später erneut prüfen.'}
                  </p>
                  <p>Abholung möglich bis {date(status.expires)}.</p>
                  {status.approved && (
                    <Button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          try {
                            const value = await send({ action: 'collect', secret: secret.trim() })
                            if (value.pending) {
                              update({ ...status, approved: false })
                              return
                            }
                            display(value)
                            enter('')
                            show(undefined)
                          } catch (e) {
                            update(undefined)
                            throw e
                          }
                        })
                      }
                    >
                      Zugang abholen
                    </Button>
                  )}
                </div>
              )}
            </section>
          )}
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
  const open = rows.filter((r) => !r.approved).length
  return (
    <section>
      <div className="row">
        <h2>Registrierungen · {open} offen</h2>
        <Button disabled={busy} onClick={() => refresh()}>
          Registrierungen aktualisieren
        </Button>
      </div>
      <p>
        Namen sind freiwillige, ungeprüfte Angaben. Gleiche bei Rückfragen die Registrierungsnummer ab.
        Nach deiner Freischaltung holt die Person ihren Zugang selbst ab.
      </p>
      {!rows.length && <p>Noch keine Registrierungen in der Warteliste.</p>}
      {[...rows]
        .sort((a, b) => Number(!!a.approved) - Number(!!b.approved))
        .map((r) => (
          <div key={r.id} className="vk-transfer">
            {r.name && (
              <b>
                <bdi>{r.name}</bdi>
              </b>
            )}
            <span>Registrierungsnummer · {r.id}</span>
            <p>
              {r.ip} · registriert am {date(r.created)} · gültig bis {date(r.expires)}
            </p>
            {r.approved ? (
              <p>Freigeschaltet · Abholung ausstehend</p>
            ) : (
              <Button
                className="primary"
                disabled={busy}
                onClick={() => refresh({ id: r.id, approve: true })}
              >
                Zugang freischalten
              </Button>
            )}
            <Button
              disabled={busy}
              onClick={() => {
                if (window.confirm('Registrierung endgültig entfernen?'))
                  refresh({ id: r.id, approve: false })
              }}
            >
              {r.approved ? 'Freigabe zurückziehen' : 'Registrierung ablehnen'}
            </Button>
          </div>
        ))}
      {error}
    </section>
  )
}
