import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { KeyRound } from 'lucide-react'
import { Button, Panel } from '../../packages/ui/index.tsx'
import {
  type Connection,
  type Provider,
  providers,
  validConnection,
  type Summary,
} from '../../packages/reporting/byok.ts'

export type KeyStore = {
  load: () => Promise<Connection | undefined>
  save: (c?: Connection) => Promise<void>
}
type Settings = { connection?: Connection; configure: () => void; revision: number }
const Context = createContext<Settings>({ configure: () => {}, revision: 0 })
export const useByok = () => useContext(Context)
export function requestExplanation(connection: Connection, report: Summary, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const worker = new Worker(new URL('./byok-worker.ts', import.meta.url), { type: 'module' })
    function stop() {
      worker.terminate()
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
    }
    function cancel() {
      stop()
      reject(Error('Anfrage beendet.'))
    }
    const timeout = setTimeout(cancel, 35000)
    if (signal.aborted) return cancel()
    signal.addEventListener('abort', cancel)
    worker.onmessage = ({ data }) => {
      stop()
      if (data.text) resolve(data.text)
      else reject(Error(data.error))
    }
    worker.onerror = () => {
      stop()
      reject(Error('Verbindung zum Modell konnte nicht gestartet werden.'))
    }
    worker.postMessage({ connection, report })
  })
}

export function ByokProvider({
  store,
  children,
  label,
}: {
  store?: KeyStore
  children: ReactNode
  label: string
}) {
  const [connection, set] = useState<Connection>()
  const [revision, bump] = useState(0)
  const [show, edit] = useState(false)
  const [saved, persist] = useState(false)
  const [bad, invalid] = useState(false)
  useEffect(() => {
    let active = true
    if (store)
      void store
        .load()
        .then((c) => {
          if (!active || !c) return
          if (!validConnection(c)) throw Error()
          set(c)
          persist(true)
          bump((n) => n + 1)
        })
        .catch(() => {
          if (active) invalid(true)
        })
    return () => {
      active = false
    }
  }, [store])
  return (
    <Context.Provider value={{ connection, revision, configure: () => edit(true) }}>
      {children}
      {show && (
        <Panel title="Eigene KI verbinden" onClose={() => edit(false)}>
          <p>
            <b>{label}</b>
          </p>
          <Setup
            existing={connection}
            saved={saved}
            bad={bad}
            canSave={!!store}
            update={async (c, remember) => {
              if (store && (saved || remember || bad)) await store.save(remember ? c : undefined)
              set(c)
              bump((n) => n + 1)
              persist(remember)
              invalid(false)
              edit(false)
            }}
          />
        </Panel>
      )}
    </Context.Provider>
  )
}
function Setup({
  existing,
  canSave,
  saved,
  bad,
  update,
}: {
  existing?: Connection
  canSave: boolean
  saved: boolean
  bad: boolean
  update: (c: Connection | undefined, remember: boolean) => Promise<void>
}) {
  const [provider, choose] = useState<Provider>(existing?.provider ?? 'openai')
  const [model, modelId] = useState(existing?.model ?? '')
  const [token, secret] = useState('')
  const [remember, keep] = useState(saved)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const next = { provider, model: model.trim(), token: token.trim() }
  async function apply(remove = false) {
    if (busy) return
    if (!remove && !validConnection(next)) {
      warn('Modell-ID und API-Schlüssel prüfen.')
      return
    }
    wait(true)
    try {
      await update(remove ? undefined : next, !remove && remember)
    } catch {
      warn('Einstellung konnte nicht gespeichert werden. Prüfe den lokalen Speicher.')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="stack">
      <p>
        Optional für diesen Arbeitsbereich. Anfragen laufen direkt von deinem Browser zum Anbieter und
        können dort Kosten verursachen. Verwende nur einen eigenen, begrenzten API-Schlüssel auf einem
        vertrauenswürdigen Gerät.
      </p>
      {bad && (
        <p role="alert">Gespeicherte Verbindung nicht lesbar. Bitte entfernen oder neu einrichten.</p>
      )}
      {existing && (
        <p>
          Aktiv · {providers[existing.provider].name} · {existing.model} ·{' '}
          {saved ? 'Auf diesem Gerät verschlüsselt' : 'Nur für diese Sitzung'}
        </p>
      )}
      <label>
        Anbieter
        <select
          value={provider}
          onChange={(e) => {
            choose(e.target.value as Provider)
            secret('')
            modelId('')
          }}
        >
          {Object.entries(providers).map(([id, p]) => (
            <option key={id} value={id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <small>Ziel · {new URL(providers[provider].url).hostname}</small>
      <label>
        Modell-ID
        <input
          value={model}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => modelId(e.target.value)}
          placeholder="Aus der Modellliste deines Anbieters"
        />
      </label>
      <label>
        Eigener API-Schlüssel
        <input
          key={provider}
          type="password"
          autoComplete="off"
          data-1p-ignore="true"
          spellCheck={false}
          value={token}
          onChange={(e) => secret(e.target.value)}
        />
      </label>
      {canSave && (
        <label className="check">
          <input type="checkbox" checked={remember} onChange={(e) => keep(e.target.checked)} />
          Auf diesem Gerät für mein Konto und dieses Firmenjahr verschlüsselt merken
        </label>
      )}
      {!remember && <small>Wird beim Verlassen des Arbeitsbereichs oder Neuladen verworfen.</small>}
      <p>
        Beim Einrichten werden keine Daten gesendet. Vor jeder Erklärung prüfst du die Kennzahlen und
        gibst die Übertragung einzeln frei.
      </p>
      {error && <p role="alert">{error}</p>}
      <Button
        className="primary"
        disabled={busy || !token.trim() || !model.trim()}
        onClick={() => apply()}
      >
        Verbindung übernehmen
      </Button>
      {(existing || bad) && (
        <Button disabled={busy} onClick={() => apply(true)}>
          Verbindung entfernen
        </Button>
      )}
    </div>
  )
}
export function ByokButton() {
  const { connection, configure } = useByok()
  if (location.protocol === 'obdesktop:')
    return <small>Externe Erklärungen sind in der Web-App verfügbar.</small>
  return (
    <div className="byok-status">
      <Button onClick={configure}>
        <KeyRound />
        {connection ? 'Verbindung verwalten' : 'Eigene KI verbinden'}
      </Button>
      <small>
        {connection
          ? providers[connection.provider].name + ' · ' + connection.model
          : 'Optional · nur mit deinem API-Schlüssel'}
      </small>
    </div>
  )
}
