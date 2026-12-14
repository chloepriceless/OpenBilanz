import { useEffect, useState } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import { digest, randomKey } from '../../../packages/vault/crypto.ts'
import type { Identity } from '../../../packages/vault/types.ts'
import { begin, endpoint, signIn, unlock, Vault, type Login } from './client.ts'
import { localLogin, localExists } from './local.ts'
import { useTask } from './common.tsx'
export type Ready = { login: Login; vault?: Vault }
export const desktop = location.protocol === 'obdesktop:'
export function LoginForm({ enter, localOnly }: { enter: (s: Ready) => void; localOnly: boolean }) {
  const [local, choose] = useState(localOnly || desktop)
  const [exists, known] = useState<boolean>()
  const [code, input] = useState('')
  const [flow, start] = useState<Awaited<ReturnType<typeof begin>>>()
  const [key, set] = useState('')
  const [seed] = useState(randomKey)
  const [deviceSecret] = useState(randomKey)
  const [repeated, repeat] = useState('')
  const [expired, expire] = useState(false)
  const [approved, accept] = useState(false)
  const [login, authorize] = useState<Login>()
  const [remember, save] = useState(false)
  const [host, select] = useState('')
  const [pair, show] = useState('')
  const { run, error, busy } = useTask()
  useEffect(() => {
    if (local)
      localExists()
        .then(known)
        .catch(() => known(undefined))
  }, [local])
  const fresh = local ? exists === false : flow?.newOwner && !flow.provider
  function cancel() {
    if (login) void login.call('logout').catch(() => {})
    location.reload()
  }
  useEffect(() => {
    if (expired || busy) return
    const timeout = () => {
      if (!fresh) return cancel()
      accept(false)
      repeat('')
      expire(true)
    }
    if (!login && !flow && !key && !code && !pair && !(local && exists === false)) return
    const limit = 120000
    let last = Date.now()
    const active = () => {
      if (Date.now() - last >= limit) timeout()
      else last = Date.now()
    }
    const check = () => {
      if (Date.now() - last >= limit) timeout()
    }
    const timer = setInterval(check, 1000)
    window.addEventListener('keydown', active)
    window.addEventListener('pointerdown', active)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', active)
      window.removeEventListener('pointerdown', active)
      document.removeEventListener('visibilitychange', check)
    }
  }, [login, flow, !!key, !!code, !!pair, local, exists, fresh, expired, busy])
  const needKey = local || !!login || (!!flow && !flow.provider)
  if (expired)
    return (
      <div className="vk-auth">
        <section>
          <h2>Einrichtung abgelaufen</h2>
          <p>
            Der zuvor angezeigte Schlüssel ist ungültig. Starte die Einrichtung neu und sichere den
            neuen Schlüssel.
          </p>
          <Button onClick={cancel}>Einrichtung neu starten</Button>
        </section>
      </div>
    )
  async function finish() {
    if (fresh && (!approved || repeated !== seed)) throw Error('Gesicherten Schlüssel bestätigen.')
    if (local) {
      const current = await localLogin(fresh ? seed : key, !!fresh)
      enter({
        login: current,
        vault: new Vault(await unlock(current, fresh ? seed : key, false), current.call, true),
      })
      return
    }
    if (login) {
      const p = await unlock(login, key, remember)
      enter({ login, vault: new Vault(p, login.call) })
      return
    }
    if (desktop) {
      if (
        !/^k-(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4})\.(kunden\.openbilanz\.de|localhost:13338)$/.test(
          host
        )
      )
        throw Error('Subdomain prüfen.')
      const origin = (host.endsWith('.localhost:13338') ? 'http://' : 'https://') + host
      const session = await endpoint(origin)<Identity>('redeem', { secret: deviceSecret })
      authorize({ org: new URL(origin).hostname, session, call: endpoint(origin, session.token) })
      return
    }
    if (code && !flow) {
      start(await begin(code))
      return
    }
    const auth = await signIn(flow, flow && !flow.provider ? (fresh ? seed : key) : undefined)
    if (auth.session.provider) enter({ login: auth })
    else {
      authorize(auth)
      start(undefined)
      input('')
      if (fresh) set(seed)
    }
  }
  return (
    <div className="vk-auth">
      <div>
        <small>OPENBILANZ · GESCHÜTZTER BEREICH</small>
        <h1>
          {local
            ? 'Lokal arbeiten'
            : login
              ? 'Tresor entsperren'
              : desktop
                ? 'Desktop verbinden'
                : 'Mit Passkey anmelden'}
        </h1>
        <p>
          {local
            ? 'Die Firmendaten dieses Tresors werden verschlüsselt auf diesem Gerät gespeichert. Sichere deine Daten zusätzlich auf einem zweiten Medium.'
            : desktop
              ? 'Nutze die Web-App zur Gerätefreigabe. Der Wiederherstellungsschlüssel bleibt auf deinem Computer.'
              : location.hostname}
        </p>
      </div>
      <section>
        {desktop && !login && (
          <div className="vk-actions">
            <Button className={local ? 'primary' : ''} onClick={() => choose(true)}>
              Lokal
            </Button>
            <Button
              className={!local ? 'primary' : ''}
              onClick={() => {
                set('')
                choose(false)
                show('')
                run(async () => show(await digest(deviceSecret)))
              }}
            >
              Hosting
            </Button>
          </div>
        )}
        {desktop && !local && !login && (
          <>
            <label>
              Kundendomain
              <input
                value={host}
                onChange={(e) => select(e.target.value.trim().toLowerCase())}
                placeholder="k-….kunden.openbilanz.de"
              />
            </label>
            <p>Gib diesen Kopplungscode in der Web-App unter „Passkeys und Geräte“ ein.</p>
            <code>{pair}</code>
          </>
        )}
        {!local && !desktop && !login && !flow && (
          <>
            <h2>Willkommen</h2>
            <p>
              Nutze einen eingerichteten Passkey oder trage bei der ersten Anmeldung deinen Einmalcode
              ein.
            </p>
            <label>
              Einmalcode (optional)
              <input
                autoComplete="off"
                type="password"
                value={code}
                onChange={(e) => input(e.target.value.trim())}
              />
            </label>
          </>
        )}
        {local && exists === undefined && (
          <p>Lokaler Speicher wird geprüft. Der Browser muss IndexedDB zulassen.</p>
        )}
        {flow?.provider && <h2>Anbieter-Passkey einrichten</h2>}
        {fresh ? (
          <div className="vk-secret">
            <h2>Dein Wiederherstellungsschlüssel</h2>
            <p>
              Speichere ihn jetzt getrennt vom Gerät, etwa im Passwortmanager. Ohne Schlüssel und ohne
              freigeschaltetes Gerät sind die Daten verloren.
            </p>
            <code>{seed}</code>
            <label>
              Gesicherten Schlüssel erneut eingeben
              <input
                type="password"
                autoComplete="off"
                value={repeated}
                onChange={(e) => repeat(e.target.value.trim())}
              />
            </label>
            <label className="check">
              <input type="checkbox" checked={approved} onChange={(e) => accept(e.target.checked)} />
              Ich habe den Schlüssel sicher aufbewahrt.
            </label>
          </div>
        ) : (
          needKey && (
            <>
              <label>
                Wiederherstellungsschlüssel
                <input
                  type="password"
                  autoComplete="off"
                  value={key}
                  onChange={(e) => set(e.target.value.trim())}
                />
              </label>
              {login?.prf && (
                <>
                  <p>Bei einem bereits freigeschalteten Passkey kannst du das Feld leer lassen.</p>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(e) => save(e.target.checked)}
                    />
                    Schlüssel auf diesem Gerät mit Passkey-PRF verschlüsselt merken
                  </label>
                </>
              )}
            </>
          )
        )}
        {error}
        <Button
          className="primary"
          disabled={
            busy ||
            (local && exists === undefined) ||
            (!!fresh && (!approved || repeated !== seed)) ||
            (!fresh && needKey && !login?.prf && key.length !== 43)
          }
          onClick={() => run(finish)}
        >
          {busy
            ? 'Bitte warten …'
            : local
              ? fresh
                ? 'Tresor anlegen'
                : 'Entsperren'
              : login
                ? 'Entsperren'
                : desktop
                  ? 'Gerät verbinden'
                  : flow
                    ? 'Passkey einrichten'
                    : code
                      ? 'Einmalcode prüfen'
                      : 'Mit Passkey anmelden'}
        </Button>
        {(flow || login) && <Button onClick={cancel}>Abbrechen</Button>}
        {localOnly && !desktop && <a href={location.pathname}>Zur Browser-App</a>}
      </section>
    </div>
  )
}
