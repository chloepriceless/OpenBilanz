import { useState } from 'react'
import { Globe } from 'lucide-react'
import { Button } from '../../../packages/ui/index.tsx'
import type { Call } from '../../../packages/vault/types.ts'
import { useTask } from './common.tsx'

type Alias = { name: string; challenge: string; active: boolean }
export function OwnDomain({ org, call }: { org: string; call: Call }) {
  const { busy, error, run } = useTask()
  const [alias, set] = useState<Alias | null>()
  const [name, edit] = useState('')
  async function request(op: string, args: Record<string, string> = {}) {
    const result = await call<{ alias: Alias | null }>(op, args)
    set(result.alias)
    if (!result.alias) edit('')
  }
  return (
    <details
      className="vk-net"
      onToggle={(e) => {
        if (e.currentTarget.open) run(() => request('alias'))
      }}
    >
      <summary>
        <Globe size={18} aria-hidden="true" /> Eigene Domain
      </summary>
      <p>
        Deine Adresse leitet per HTTPS zur Anmeldung auf <code>{org}</code> weiter. Passkeys und
        Netzwerkregeln bleiben gültig.
      </p>
      {error}
      {alias === null && (
        <>
          <label>
            Eigene Subdomain
            <input
              placeholder="buchhaltung.firma.de"
              autoCapitalize="none"
              spellCheck={false}
              autoComplete="off"
              maxLength={239}
              value={name}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <Button
            className="primary"
            disabled={busy || !name.trim()}
            onClick={() => run(() => request('requestAlias', { name: name.trim() }))}
          >
            DNS-Einträge anzeigen
          </Button>
        </>
      )}
      {alias && (
        <>
          <p role="status">
            {alias.active
              ? 'DNS bestätigt. Die HTTPS-Einrichtung kann einige Minuten dauern.'
              : 'Lege beide Einträge bei deinem DNS-Anbieter an. Deaktiviere die Proxy-Funktion für den CNAME.'}
          </p>
          <dl className="vk-records">
            <dt>CNAME · Name</dt>
            <dd>
              <code>{alias.name}</code>
            </dd>
            <dt>Ziel</dt>
            <dd>
              <code>{org}.</code>
            </dd>
            <dt>TXT · Name</dt>
            <dd>
              <code>_openbilanz.{alias.name}</code>
            </dd>
            <dt>Wert</dt>
            <dd>
              <code>openbilanz={alias.challenge}</code>
            </dd>
          </dl>
          <p>
            Falls dein Anbieter die Domain ergänzt, gib nur den vorderen Teil des Namens ein. Lass beide
            Einträge bestehen. Die Adressen können in öffentlichen Zertifikatsprotokollen erscheinen.
          </p>
          <Button
            className="primary"
            disabled={busy}
            onClick={() => run(() => request('verifyAlias', { challenge: alias.challenge }))}
          >
            {alias.active ? 'Erneut prüfen' : 'DNS prüfen und aktivieren'}
          </Button>
          <Button
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  'Weiterleitung entfernen? Lösche anschließend auch die beiden DNS-Einträge bei deinem Anbieter.'
                )
              )
                run(() => request('removeAlias', { challenge: alias.challenge }))
            }}
          >
            Domain entfernen
          </Button>
        </>
      )}
    </details>
  )
}
