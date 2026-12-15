import { useEffect, useState } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import type { Call } from '../../../packages/vault/types.ts'
import { useTask } from './common.tsx'
type Status = {
  enabled: boolean
  address?: string
  confirmed?: boolean
  invoices?: boolean
  invalid?: boolean
  expired?: boolean
  pending?: boolean
  failed?: boolean
}
export function OwnerMail({ call }: { call: Call }) {
  const { busy, run, error } = useTask()
  const [state, set] = useState<Status>()
  const [value, input] = useState('')
  const [optIn, choose] = useState(false)
  const [code, enter] = useState('')
  function request(action: string, params: Record<string, unknown> = {}) {
    run(async () => {
      const result = await call<Status>('ownerMail', { action, ...params })
      set(result)
      if (!result.invalid) enter('')
      if (action === 'remove') {
        input('')
        choose(false)
      }
    })
  }
  useEffect(() => request('status'), [])
  return (
    <section>
      <h2>E-Mail und Benachrichtigungen</h2>
      {error}
      {state && !state.enabled && (
        <p>
          Der E-Mail-Versand ist noch nicht eingerichtet. Anmeldelink und Rechnungen bleiben in
          OpenBilanz verfügbar.
        </p>
      )}
      {state?.enabled && !state.confirmed && (
        <>
          <p>
            Erhalte den Anmeldelink für diesen Tresor per E-Mail. Der Versand erfolgt über SMTP2GO.
            Deine Adresse bleibt bis zum Entfernen gespeichert, ohne Bestätigung etwa einen Tag.
          </p>
          {!state.address ? (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                request('request', { address: value.trim() })
              }}
            >
              <label>
                E-Mail-Adresse des Inhabers
                <input
                  required
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  value={value}
                  onChange={(event) => input(event.target.value)}
                />
              </label>
              <Button type="submit" disabled={busy || !value.trim()}>
                Anmeldelink und Bestätigungscode senden
              </Button>
            </form>
          ) : (
            <>
              <p>
                Bestätige die Adresse <b>{state.address}</b> mit dem achtstelligen Code. Er gilt 20
                Minuten und ersetzt keinen Passkey.
              </p>
              {state.invalid && <p role="alert">Der Code stimmt nicht.</p>}
              {state.expired ? (
                <p role="alert">Bitte fordere einen neuen Code an.</p>
              ) : (
                <>
                  <label>
                    Bestätigungscode
                    <input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={8}
                      value={code}
                      onChange={(event) => enter(event.target.value.trim())}
                    />
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={optIn} onChange={(e) => choose(e.target.checked)} />
                    Bei neuen Hostingrechnungen einen Link zur Abrechnung erhalten
                  </label>
                  <Button
                    disabled={busy || !/^\d{8}$/.test(code)}
                    onClick={() => request('confirm', { code, invoices: optIn })}
                  >
                    E-Mail bestätigen
                  </Button>
                </>
              )}
              <Button disabled={busy} onClick={() => request('request', { address: state.address })}>
                Code erneut senden
              </Button>
            </>
          )}
        </>
      )}
      {state?.confirmed && (
        <>
          <p>
            Bestätigt · <b>{state.address}</b>
          </p>
          {state.enabled && (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={!!state.invoices}
                  onChange={(event) => request('invoices', { enabled: event.target.checked })}
                />
                Bei neuen Hostingrechnungen einen Link zur Abrechnung erhalten
              </label>
              <p>
                Die E-Mail enthält keine Rechnungsbeträge oder Anhänge. Auch Testrechnungen lösen einen
                gekennzeichneten Hinweis aus.
              </p>
              <Button disabled={busy} onClick={() => request('login')}>
                Anmeldelink erneut senden
              </Button>
            </>
          )}
        </>
      )}
      {state?.address && (
        <Button
          disabled={busy}
          onClick={() => {
            if (window.confirm('E-Mail-Adresse entfernen und Benachrichtigungen abstellen?'))
              request('remove')
          }}
        >
          Adresse entfernen
        </Button>
      )}
      {state?.pending && (
        <p role="status">
          {state.failed
            ? 'Versand fehlgeschlagen. Bitte später erneut versuchen.'
            : 'Versand vorgemerkt.'}{' '}
          <Button disabled={busy} onClick={() => request('status')}>
            Versandstatus prüfen
          </Button>
        </p>
      )}
    </section>
  )
}
