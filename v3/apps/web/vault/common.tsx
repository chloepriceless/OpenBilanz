import { useEffect, useState, useRef } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import { confirmPasskey, localSlot, syncPasskey, type Login } from './client.ts'
export function useTask() {
  const [busy, wait] = useState(false)
  const [message, warn] = useState('')
  const active = useRef(false)
  async function run(work: () => Promise<void>) {
    if (active.current) return
    active.current = true
    warn('')
    wait(true)
    try {
      await work()
    } catch (e) {
      warn(
        e instanceof Error && e.name === 'Error' && e.message.length < 110
          ? e.message
          : 'Vorgang fehlgeschlagen. Zugang, Schlüssel oder Verbindung prüfen.'
      )
    } finally {
      active.current = false
      wait(false)
    }
  }
  return { run, busy, error: message ? <p role="alert">{message}</p> : null }
}
export function Secret({ title, code, clear }: { title: string; code: string; clear: () => void }) {
  return (
    <div className="vk-secret">
      <b>{title}</b>
      <p>Einmalcode · 24 Stunden gültig</p>
      <code>{code}</code>
      <p>
        Nur an die geprüfte Person weitergeben. Den Wiederherstellungsschlüssel über einen getrennten
        sicheren Kanal übermitteln.
      </p>
      <Button onClick={clear}>Ausblenden</Button>
    </div>
  )
}
type Device = { id: string; current: boolean; created: number }
function PasskeyUnlock({ login, secret }: { login: Login; secret: string }) {
  const { run, busy, error } = useTask()
  const [synced, setSynced] = useState(!!login.session.passkeyWrap)
  const [local, setLocal] = useState(false)
  useEffect(() => {
    void localSlot(login).then((slot) => setLocal(!!localStorage.getItem(slot)))
  }, [login])
  return (
    <>
      <h3>Mit Passkey entsperren</h3>
      {error}
      {synced ? (
        <p>Für diesen Passkey aktiviert. Bewahre deinen Wiederherstellungsschlüssel separat auf.</p>
      ) : login.prf ? (
        <p>
          Öffne den Tresor zum Beispiel auf dem iPhone mit demselben persönlichen Passkey. Der Server
          erhält nur eine mit dem Passkey verschlüsselte Kopie des Schlüssels. Jedes Gerät mit diesem
          Passkey und PRF-Unterstützung kann sie entschlüsseln.
        </p>
      ) : (
        <p>
          Dieser Browser oder Passwortmanager hat keine Passkey-Verschlüsselung (PRF) bereitgestellt.
          Versuche die Anmeldung mit demselben Passkey in einem anderen Browser.
        </p>
      )}
      {(synced || login.prf) && (
        <Button
          disabled={busy}
          onClick={() =>
            run(async () => {
              if (
                synced &&
                !window.confirm(
                  'Verschlüsselte Kopie für diesen Passkey löschen? Lokale Kopien und aktive Sitzungen bleiben erhalten.'
                )
              )
                return
              await syncPasskey(login, secret, !synced)
              setSynced(!synced)
            })
          }
        >
          {synced ? 'Freigabe für weitere Geräte entfernen' : 'Für weitere Geräte freigeben'}
        </Button>
      )}
      {local && (
        <Button
          disabled={busy}
          onClick={() =>
            run(async () => {
              if (
                !window.confirm(
                  'Lokale Kopie löschen? Sichere zuvor deinen Wiederherstellungsschlüssel.'
                )
              )
                return
              localStorage.removeItem(await localSlot(login))
              setLocal(false)
            })
          }
        >
          Lokale Schlüsselkopie löschen
        </Button>
      )}
    </>
  )
}
export function Devices({ login, lock, secret }: { login: Login; lock: () => void; secret?: string }) {
  const [devices, set] = useState<Device[]>([])
  const [code, give] = useState('')
  const [pair, enter] = useState('')
  const [done, confirm] = useState(false)
  const { run, error, busy } = useTask()
  type Session = { sid: string; desktop: boolean; created: number; expires: number; current: boolean }
  const [sessions, show] = useState<Session[]>([])
  async function refresh() {
    const x = await login.call<{ devices: Device[]; sessions: Session[] }>('devices')
    set(x.devices)
    show(x.sessions)
  }
  if (!login.device && !login.session.token) return null
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) run(refresh)
      }}
    >
      <summary>Passkeys und Geräte</summary>
      {login.device && secret && !login.session.provider && (
        <PasskeyUnlock login={login} secret={secret} />
      )}
      <h3>Aktive Sitzungen</h3>
      {sessions.map((s) => (
        <p key={s.sid}>
          {s.desktop ? 'Desktop' : 'Browser'} · Anmeldung {new Date(s.created).toLocaleString('de-DE')}{' '}
          · gültig bis {new Date(s.expires).toLocaleTimeString('de-DE')}{' '}
          {s.current ? (
            ' · Hier'
          ) : (
            <Button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await login.call('end', { sid: s.sid })
                  await refresh()
                })
              }
            >
              Sitzung beenden
            </Button>
          )}
        </p>
      ))}
      <Button
        disabled={busy}
        onClick={() =>
          run(async () => {
            if (window.confirm('Alle Sitzungen einschließlich dieser beenden?')) {
              await login.call('endAll')
              lock()
            }
          })
        }
      >
        Überall abmelden
      </Button>
      {!!login.device && (
        <>
          {devices.map((d) => (
            <div key={d.id}>
              <p>
                {d.id.slice(0, 10)} · {new Date(d.created).toLocaleDateString('de-DE')}{' '}
                {d.current ? ' · Aktuell' : ''}
              </p>
              {!d.current && (
                <Button
                  onClick={() =>
                    run(async () => {
                      if (window.confirm('Passkey entfernen und alle Sitzungen beenden?')) {
                        await login.call('forget', { id: d.id, confirm: await confirmPasskey() })
                        lock()
                      }
                    })
                  }
                >
                  Passkey entfernen
                </Button>
              )}
            </div>
          ))}
          <Button
            disabled={busy}
            onClick={() =>
              run(async () =>
                give(
                  (await login.call<{ code: string }>('extra', { confirm: await confirmPasskey() }))
                    .code
                )
              )
            }
          >
            Weiteren Passkey einrichten
          </Button>
          {code && (
            <Secret
              code={code}
              title="Auf dem zweiten Gerät mit Einmalcode anmelden"
              clear={() => give('')}
            />
          )}
          {!login.session.provider && (
            <>
              <h3>Desktop verbinden</h3>
              <p>
                Nur den Code aus deiner eigenen OpenBilanz-App bestätigen. Das Gerät erhält eine Sitzung
                mit deinen Rechten.
              </p>
              <input
                aria-label="Kopplungscode"
                value={pair}
                onChange={(e) => {
                  enter(e.target.value.trim())
                  confirm(false)
                }}
              />
              <Button
                disabled={busy || !/^[a-zA-Z0-9_-]{43}$/.test(pair)}
                onClick={() =>
                  run(async () => {
                    await login.call('pair', { challenge: pair })
                    enter('')
                    confirm(true)
                  })
                }
              >
                Gerät 90 Sekunden freigeben
              </Button>
              {done && <p>Freigegeben. Jetzt am Computer verbinden.</p>}
            </>
          )}
        </>
      )}
      {error}
    </details>
  )
}
