import { useState } from 'react'
import { Button, download } from '../../../packages/ui/index.tsx'
import type { Call, Customer } from '../../../packages/vault/types.ts'
import { useTask } from './common.tsx'
export function CustomerSetup({ customer, call }: { customer?: Customer; call: Call }) {
  const { busy, run, error } = useTask()
  const [checked, show] = useState<{ a: boolean; aaaa: boolean }>()
  if (!customer?.dns) return null
  const { domain, ipv4, ipv6 } = customer.dns
  const zone = domain + '. 300 IN A ' + ipv4 + '\n' + domain + '. 300 IN AAAA ' + ipv6 + '\n'
  return (
    <details className="vk-net" open>
      <summary>Einrichtung · DNS und Zugang</summary>
      <p>
        1. Prüfe die Zieladressen für <code>{domain}</code>. Bei automatischer DNS-Verwaltung legt der
        Server die Einträge an. Andernfalls beide Werte beim DNS-Anbieter eintragen.
      </p>
      <dl className="vk-records">
        <dt>A · IPv4</dt>
        <dd>
          <code>{ipv4}</code>
        </dd>
        <dt>AAAA · reservierte IPv6</dt>
        <dd>
          <code>{ipv6}</code>
        </dd>
      </dl>
      <p>
        AAAA erst nach Freigabe des IPv6-Zugangs für das Kundennetz veröffentlichen. Bis dahin reicht
        der vorhandene IPv4-Platzhalter.
      </p>
      <Button onClick={() => download(zone, 'DNS-' + domain + '.zone', 'text/plain')}>DNS-Datei</Button>
      <Button
        disabled={busy}
        onClick={() => run(async () => show(await call('inspectDNS', { domain })))}
      >
        DNS prüfen
      </Button>
      {error}
      {checked && (
        <p role="status">
          A {checked.a ? 'bestätigt' : 'prüfen'} · AAAA{' '}
          {checked.aaaa ? 'bestätigt' : 'offen oder abweichend'}
        </p>
      )}
      <p>2. HTTPS aus dem freigegebenen Netz prüfen. Die DNS-Prüfung umfasst keine Anmeldung.</p>
      <p>
        3. Bei Selbstregistrierung holt der Inhaber Adresse und Einmalcode selbst ab. Bei manueller
        Anlage <code>https://{domain}/</code> und Einmalcode getrennt übermitteln.
      </p>
      <b>{customer.enrolled ? 'Inhaber registriert' : 'Erstanmeldung ausstehend'}</b>
    </details>
  )
}
