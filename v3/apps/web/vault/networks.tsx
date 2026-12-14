import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Button } from '../../../packages/ui/index.tsx'
import type { Call } from '../../../packages/vault/types.ts'
import { useTask } from './common.tsx'

export const lines = (value: string) => value.split(/[,;\s]+/).filter(Boolean)
export function Ranges({ text, update }: { text: string; update: (value: string) => void }) {
  return (
    <label>
      Erlaubte IP-Adressen und Netze
      <textarea
        rows={3}
        value={text}
        onChange={(e) => update(e.target.value)}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        maxLength={2200}
        placeholder={'203.0.113.42\n198.51.100.0/24\n2001:db8:1234::/48'}
      />
      <small>
        Eine IPv4- oder IPv6-Adresse oder ein CIDR-Netz pro Zeile. Maximal 32 Einträge. Bei Netzen die
        Netzadresse eingeben.
      </small>
    </label>
  )
}
type Policy = { ip: string; rules: string[]; revision: number }
export function Networks({ call }: { call: Call }) {
  const { run, busy, error } = useTask()
  const [policy, set] = useState<Policy>()
  const [text, update] = useState('')
  const [message, info] = useState('')
  function display(next: Policy) {
    set(next)
    update(next.rules.join('\n'))
  }
  async function load() {
    info('')
    display(await call<Policy>('networks'))
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) run(load)
      }}
      className="vk-net"
    >
      <summary>
        <ShieldCheck size={18} aria-hidden="true" /> Netzwerkzugriff
      </summary>
      {error}
      {policy && (
        <>
          <p>
            Diese Regel gilt für die gesamte Subdomain, alle Firmen, Teammitglieder und verbundenen
            Geräte.
          </p>
          <div className="vk-source">
            <span>
              Deine aktuelle IP <b>{policy.ip}</b>
            </span>
            <Button
              disabled={busy || lines(text).includes(policy.ip)}
              onClick={() => update([...lines(text), policy.ip].join('\n'))}
            >
              IP hinzufügen
            </Button>
          </div>
          <Ranges
            text={text}
            update={(v) => {
              info('')
              update(v)
            }}
          />
          <p>
            Halte bei wechselnder IP einen zweiten Zugang bereit, etwa über ein festes Firmennetz. Deine
            aktuelle IP muss freigegeben bleiben.
          </p>
          <Button
            className="primary"
            disabled={busy || !lines(text).length || lines(text).join('\n') === policy.rules.join('\n')}
            onClick={() =>
              run(async () => {
                if (
                  !window.confirm(
                    'Netzwerkzugriff ändern? Entfernte Netze verlieren beim nächsten Zugriff die Verbindung.'
                  )
                )
                  return
                display(
                  await call<Policy>('setNetworks', { rules: lines(text), revision: policy.revision })
                )
                info('Netzwerkzugriff gespeichert.')
              })
            }
          >
            Zugriff speichern
          </Button>
          <Button disabled={busy} onClick={() => run(load)}>
            Neu laden
          </Button>
          {message && <p role="status">{message}</p>}
        </>
      )}
    </details>
  )
}
