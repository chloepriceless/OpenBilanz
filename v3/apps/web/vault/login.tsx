import { useEffect, useState, useRef } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import { digest, randomKey } from '../../../packages/vault/crypto.ts'
import type { Identity } from '../../../packages/vault/types.ts'
import {
  localSlot,
  pastedKey,
  recoveryKey,
  syncPasskey,
  begin,
  endpoint,
  signIn,
  unlock,
  Vault,
  type Login,
} from './client.ts'
import { KeyCheck } from './key-check.tsx'
import { localLogin, localExists } from './local.ts'
import { useTask } from './common.tsx'
export type Ready = { login: Login; vault?: Vault }
export const desktop = location.protocol === 'obdesktop:'
// Only an unpackaged development app marks itself for the plain-HTTP loopback test server.
export function desktopHost(
  host: string,
  loopback = !!document.querySelector('meta[name="ob-vault"][data-loopback]')
) {
  return new RegExp(
    '^k-(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4})\\.(kunden\\.openbilanz\\.de' +
      (loopback ? '|localhost:13338' : '') +
      ')$'
  ).test(host)
}
export function LoginForm({ enter, localOnly }: { enter: (s: Ready) => void; localOnly: boolean }) {
  const [local, choose] = useState(localOnly || desktop)
  const [exists, known] = useState<boolean>()
  const [enrolling, enroll] = useState(false)
  const [sync, share] = useState(false)
  const [code, input] = useState('')
  const [flow, start] = useState<Awaited<ReturnType<typeof begin>>>()
  const [key, set] = useState('')
  const manual = useRef<HTMLInputElement>(null)
  const [autofill, allowFill] = useState(false)
  const [compare, reveal] = useState(false)
  useEffect(() => {
    if (!compare) return
    const hide = () => reveal(false)
    const timer = setTimeout(hide, 60000)
    document.addEventListener('visibilitychange', hide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [compare])
  const [hasCopy, setCopy] = useState(false)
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
    reveal(false)
    // Password managers may change the DOM without notifying React. Read once before any await.
    const entered = manual.current ? pastedKey(manual.current.value) : key
    if (manual.current) {
      if (!entered) throw Error('Bitte füge deinen Wiederherstellungsschlüssel ein.')
      set(entered)
    }
    if (fresh && (!approved || repeated !== seed)) throw Error('Gesicherten Schlüssel bestätigen.')
    if (local) {
      const current = await localLogin(fresh ? seed : recoveryKey(entered), !!fresh)
      enter({
        login: current,
        vault: new Vault(await unlock(current, fresh ? seed : entered, false), current.call, true),
      })
      return
    }
    if (login) {
      const p = await unlock(login, entered, remember)
      if (sync) await syncPasskey(login, p.key, true)
      enter({ login, vault: new Vault(p, login.call) })
      return
    }
    if (desktop) {
      if (!desktopHost(host)) throw Error('Subdomain prüfen.')
      const origin = (host.endsWith('.localhost:13338') ? 'http://' : 'https://') + host
      const session = await endpoint(origin)<Identity>('redeem', { secret: deviceSecret })
      authorize({ org: new URL(origin).hostname, session, call: endpoint(origin, session.token) })
      return
    }
    if (enrolling && !flow) {
      start(await begin(code))
      return
    }
    const auth = await signIn(
      flow,
      flow && !flow.provider ? (fresh ? seed : recoveryKey(entered)) : undefined
    )
    if (auth.session.provider) enter({ login: auth })
    else {
      if (flow && !fresh) set(entered)
      let saved = false
      if (!flow) {
        try {
          saved = !!localStorage.getItem(await localSlot(auth))
        } catch {
          /* Manual unlock remains available. */
        }
        setCopy(saved)
      }
      if (!flow && auth.prf && (auth.session.passkeyWrap || saved)) {
        try {
          const principal = await unlock(auth, '', false)
          enter({ login: auth, vault: new Vault(principal, auth.call) })
          return
        } catch (error) {
          authorize(auth)
          throw error
        }
      }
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
                : enrolling
                  ? 'Zugang einrichten'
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
            {enrolling ? (
              <label>
                Einmalcode
                <input
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  data-1p-ignore="true"
                  data-lpignore="true"
                  type="password"
                  value={code}
                  onChange={(e) => input(pastedKey(e.target.value))}
                />
                <small>
                  Nur den Einmalcode für die Einrichtung einfügen. Der Wiederherstellungsschlüssel
                  bleibt auf deinem Gerät.
                </small>
              </label>
            ) : (
              <p>
                Wähle deinen Passkey, zum Beispiel aus 1Password. Ein bereits freigeschalteter Passkey
                öffnet auch den Tresor.
              </p>
            )}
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
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => repeat(pastedKey(e.target.value))}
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
              {login && enrolling ? (
                <p>Der Passkey ist eingerichtet. Du kannst jetzt den Tresor öffnen.</p>
              ) : (
                <>
                  {login && !desktop && !fresh && (
                    <p>
                      Passkey bestätigt.{' '}
                      {hasCopy || login.session.passkeyWrap
                        ? login.prf
                          ? 'Die gespeicherte Kopie konnte den Tresor nicht öffnen.'
                          : 'Eine verschlüsselte Kopie ist vorhanden. Bitte nutze den ursprünglichen Browser und denselben Passwortmanager mit Passkey-Verschlüsselung (PRF).'
                        : 'Für diesen Passkey ist hier keine Schlüsselkopie verfügbar.'}
                    </p>
                  )}
                  <label>
                    Wiederherstellungsschlüssel
                    <input
                      type="password"
                      key={autofill ? 'fill' : 'manual'}
                      ref={manual}
                      name={autofill ? 'password' : undefined}
                      data-1p-ignore={autofill ? undefined : 'true'}
                      data-lpignore={autofill ? undefined : 'true'}
                      autoComplete={autofill ? 'current-password' : 'off'}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      defaultValue=""
                      onInput={(e) => {
                        reveal(false)
                        set(pastedKey(e.currentTarget.value))
                      }}
                    />
                  </label>
                  <p>
                    Füge die 43 Zeichen aus „Dein Wiederherstellungsschlüssel“ ein. Die Prüfung erfolgt
                    auf diesem Gerät.
                  </p>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      set('')
                      reveal(false)
                      allowFill(!autofill)
                    }}
                  >
                    {autofill ? 'Zur manuellen Eingabe' : 'Automatisches Ausfüllen zulassen'}
                  </Button>
                  {key.length === 43 &&
                    (compare ? (
                      <KeyCheck
                        value={key}
                        close={() => reveal(false)}
                        replace={(v) => {
                          if (manual.current) manual.current.value = v
                          set(v)
                        }}
                      />
                    ) : (
                      <Button
                        disabled={busy}
                        onClick={() => {
                          const actual = pastedKey(manual.current?.value ?? '')
                          set(actual)
                          reveal(actual.length === 43)
                        }}
                      >
                        43 Zeichen offen vergleichen
                      </Button>
                    ))}
                </>
              )}
              {login?.prf && (
                <>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(e) => save(e.target.checked)}
                    />
                    Auf diesem Gerät mit Passkey entsperren
                  </label>
                  {!login.session.passkeyWrap && (
                    <>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={sync}
                          onChange={(e) => share(e.target.checked)}
                        />
                        Auch auf anderen Geräten mit demselben Passkey entsperren
                      </label>
                      <p>
                        OpenBilanz speichert dazu eine mit deinem Passkey verschlüsselte Kopie auf dem
                        Server. Verwende nur einen persönlichen Passkey.
                      </p>
                    </>
                  )}
                </>
              )}
            </>
          )
        )}
        {error}
        {error && login && !enrolling && (
          <p>
            Vergleiche bei einem Screenshot die Zeichen mit dem Original. Der Einmalcode für die
            Einrichtung ist ebenfalls 43 Zeichen lang. Lösche keine Browserdaten.
          </p>
        )}
        <Button
          className="primary"
          disabled={
            busy ||
            (local && exists === undefined) ||
            (!!fresh && (!approved || repeated !== seed)) ||
            (enrolling && !flow && !login && !code)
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
                    : enrolling
                      ? 'Einmalcode prüfen'
                      : 'Mit Passkey anmelden'}
        </Button>
        {!local && !desktop && !login && !flow && (
          <Button
            disabled={busy}
            onClick={() => {
              input('')
              enroll(!enrolling)
            }}
          >
            {enrolling ? 'Zurück zur Anmeldung' : 'Einmalcode verwenden'}
          </Button>
        )}
        {(flow || login) && <Button onClick={cancel}>Abbrechen</Button>}
        {localOnly && !desktop && <a href={location.pathname}>Zur Browser-App</a>}
      </section>
    </div>
  )
}
