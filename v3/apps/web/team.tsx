import { useState, useEffect } from 'react'
import { ShieldCheck, Plus, Copy } from 'lucide-react'
import { Button, Panel, day, download } from '../../packages/ui/index.tsx'
import { active, type Member, type TeamView, type TeamAction } from '../../packages/permissions/team.ts'
import type { Actor } from '../../packages/permissions/index.ts'
import type { Client } from '../../packages/sdk/index.ts'
const roles: Record<string, string> = {
  owner: 'Inhaber',
  approve: 'Freigabe',
  draft: 'Entwürfe',
  read: 'Lesen',
  advisor: 'Monatsabruf',
}
const choices = (mcp: boolean) =>
  (mcp ? ['read', 'draft'] : ['read', 'draft', 'approve']).map((r) => (
    <option key={r} value={r}>
      {roles[r]}
    </option>
  ))
export function Team({ client, actor, open }: { client?: Client; actor: Actor; open: () => void }) {
  const [data, set] = useState<TeamView>(),
    [panel, show] = useState<'new' | Member>(),
    [token, key] = useState(''),
    [channel, mode] = useState<Member['channel']>('Web'),
    [error, warn] = useState(''),
    [busy, wait] = useState(false),
    [copied, mark] = useState(false)
  useEffect(() => {
    let live = true
    if (client && actor.role === 'owner')
      client
        .team()
        .then((r) => {
          if (live) set(r)
        })
        .catch(() => {
          if (live) warn('Zugänge nicht verfügbar.')
        })
    return () => {
      live = false
    }
  }, [client, actor.role])
  function close() {
    show(undefined)
    key('')
    mode('Web')
    warn('')
    mark(false)
  }
  async function update(input: TeamAction) {
    if (!client) return
    warn('')
    wait(true)
    try {
      const result = await client.modify(input)
      if (result.token) key(result.token)
      else close()
      set(await client.team())
    } catch (e) {
      warn((e as Error).message)
    } finally {
      wait(false)
    }
  }
  async function exportAccess() {
    if (!client || busy) return
    wait(true)
    warn('')
    try {
      const latest = await client.team()
      if (latest.tenant !== actor.tenant || !latest.history) throw Error()
      set(latest)
      download(JSON.stringify(latest, null, 2), 'Berechtigungen.json')
    } catch {
      warn('Berechtigungsverlauf konnte nicht geladen werden. Zugang und Serverstand prüfen.')
    } finally {
      wait(false)
    }
  }
  if (!client || actor.role !== 'owner')
    return (
      <section>
        <h2>Zugänge und Rollen</h2>
        <p>
          {!client
            ? 'Dieser Arbeitsbereich läuft im Browser. Für getrennte Zugänge benötigst du eine Firma auf dem privaten Server.'
            : 'Zugänge können nur Inhaber verwalten.'}
        </p>
        <Button onClick={open}>Arbeitsbereich öffnen</Button>
      </section>
    )
  const tenant = actor.tenant
  return (
    <div className="closing-grid">
      <section>
        <div className="row">
          <h2>Team und Integrationen</h2>
          <Button className="primary" disabled={!data} onClick={() => show('new')}>
            <Plus />
            Zugang anlegen
          </Button>
        </div>
        <p>
          Ein Webzugang gilt für den gesamten Arbeitsbereich. Er kann mehrere Mandanten und
          Geschäftsjahre enthalten. Vor einer Freigabe den tatsächlichen Inhalt prüfen.
        </p>
        {error && !panel && <p role="alert">{error}</p>}
        {data && (
          <>
            {data.members.map((m) => (
              <div className="block row" key={m.id}>
                <div>
                  <b>{m.name}</b>
                  <small>
                    {m.channel} · {roles[m.role]}
                    <br />
                    Zugangskennung {m.id}
                    {m.expires ? ' · Bis ' + day(m.expires) : ''}
                  </small>
                </div>
                {active(m) ? (
                  <Button onClick={() => show(m)}>Verwalten</Button>
                ) : (
                  <span className="badge">{m.revoked ? 'Widerrufen' : 'Abgelaufen'}</span>
                )}
              </div>
            ))}
            {!data.members.length && <div className="note">Noch keine zusätzlichen Zugänge.</div>}
            {data.history && (
              <details>
                <summary>Berechtigungsverlauf · {data.history.length} Änderungen</summary>
                <p>
                  Vergabe, Rollenwechsel und Widerruf zusätzlicher Zugänge ab Einführung der
                  Aufzeichnung. Für statische Zugänge gilt der aktuelle Konfigurationsstand. Frühere
                  Konfigurationen getrennt sichern.
                </p>
                <Button onClick={exportAccess} disabled={busy}>
                  Berechtigungen als JSON sichern
                </Button>
                <small>Enthält Namen und Zugangskennungen. Vertraulich aufbewahren.</small>
              </details>
            )}
            <h3>Über die Serverkonfiguration verwaltet</h3>
            {data.configured.map((a, i) => (
              <div key={i} className="block row">
                <b>{a.name}</b>
                <small>
                  {a.channel} · {roles[a.role]}
                  {a.advisorPeriods && <> · Freigegebene Monate {a.advisorPeriods.join(', ')}</>}
                  {a.accessId && (
                    <>
                      <br />
                      Zugangskennung {a.accessId}
                    </>
                  )}
                </small>
              </div>
            ))}
          </>
        )}
      </section>
      <section>
        <div className="row">
          <h2>Berechtigungen</h2>
          <ShieldCheck />
        </div>
        <p>
          <b>Lesen</b> erlaubt im Web den Zugriff auf alle Firmendaten einschließlich Dateien und
          Sicherungen und frühere Feldstände. Bei begrenztem Prüfungsumfang nur einen zuvor abgegrenzten
          Bestand freigeben.
        </p>
        <p>
          <b>Entwürfe</b> ergänzt Vorschläge im Posteingang.
        </p>
        <p>
          <b>Freigabe</b> erlaubt unter anderem Buchungen, Änderungen an Kontakten und das Ausstellen
          von Rechnungen.
        </p>
        <p>
          MCP-Schlüssel erlauben nur die zugehörigen Werkzeuge. Ein Widerruf greift bei der nächsten
          Anfrage. Bereits geladene Daten bleiben beim Empfänger.
        </p>
      </section>
      {panel && (
        <Panel
          title={token ? 'Schlüssel sichern' : panel === 'new' ? 'Zugang anlegen' : 'Zugang verwalten'}
          onClose={() => {
            if (!busy) close()
          }}
        >
          {token ? (
            <>
              <p>
                Dieser Schlüssel wird nur einmal angezeigt. Bewahre ihn geschützt auf und übergib ihn
                über einen sicheren Kanal.
              </p>
              <pre className="secret">{token}</pre>
              <Button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(token)
                    mark(true)
                  } catch {
                    warn('Bitte den Schlüssel manuell kopieren.')
                  }
                }}
              >
                <Copy />
                {copied ? 'Kopiert' : 'Schlüssel kopieren'}
              </Button>
              <Button className="primary" disabled={busy} onClick={close}>
                Fertig
              </Button>
            </>
          ) : panel === 'new' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
                void update({
                  type: 'create',
                  tenant,
                  channel,
                  name: f.name,
                  role: f.role as Member['role'],
                  expires: f.expires || undefined,
                })
              }}
            >
              <label>
                Benutzername
                <input name="name" required maxLength={80} />
              </label>
              <label>
                Zugangsart
                <select value={channel} onChange={(e) => mode(e.target.value as Member['channel'])}>
                  <option>Web</option>
                  {!data?.external && <option>MCP</option>}
                </select>
              </label>
              <label>
                Rolle
                <select name="role" key={channel}>
                  {choices(channel === 'MCP')}
                </select>
              </label>
              <label>
                Gültig bis (optional, UTC)
                <input type="date" name="expires" min={new Date().toISOString().slice(0, 10)} />
              </label>
              <Button type="submit" className="primary" disabled={busy}>
                Schlüssel erzeugen
              </Button>
            </form>
          ) : (
            <>
              <b>
                {panel.name} · {panel.channel}
              </b>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void update({
                    type: 'role',
                    tenant,
                    id: panel.id,
                    role: new FormData(e.currentTarget).get('role') as Member['role'],
                  })
                }}
              >
                <label>
                  Rolle
                  <select defaultValue={panel.role} name="role">
                    {choices(panel.channel === 'MCP')}
                  </select>
                </label>
                <Button type="submit" disabled={busy}>
                  Rolle speichern
                </Button>
              </form>
              <details>
                <summary>Zugang widerrufen</summary>
                <p>Der Schlüssel wird dauerhaft ungültig.</p>
                <Button
                  disabled={busy}
                  onClick={() => update({ type: 'revoke', id: panel.id, tenant })}
                >
                  Widerruf bestätigen
                </Button>
              </details>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </Panel>
      )}
    </div>
  )
}
