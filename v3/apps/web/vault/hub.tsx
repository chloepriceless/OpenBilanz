import { useEffect, useState } from 'react'
import { Button, download } from '../../../packages/ui/index.tsx'
import { empty, type State } from '../../../packages/core/schema.ts'
import { preview, type Candidate } from '../../../packages/database/migration.ts'
import { encryptBackup } from '../../../packages/database/encrypted-backup.ts'
import { memberKey, signer } from '../../../packages/vault/crypto.ts'
import type { Access, Index, Pointer } from '../../../packages/vault/types.ts'
import { RetryLater, type Vault, type Login, type Opened } from './client.ts'
import { Proposals } from './proposals.tsx'
import { Subscription } from './subscription.tsx'
import { OwnDomain } from './own-domain.tsx'
import { Networks } from './networks.tsx'
import { Devices, Secret, useTask } from './common.tsx'
import { Reports } from './support.tsx'
import { SupportReport } from '../support.tsx'

type FileInfo = { p: Pointer; name: string }
export function Hub({
  vault,
  login,
  open,
  lock,
}: {
  vault: Vault
  login: Login
  open: (x?: Opened) => void
  lock: () => void
}) {
  const { run, error, busy } = useTask()
  const [index, show] = useState<Index>()
  const [rows, display] = useState<FileInfo[]>([])
  const [invite, give] = useState<{ code: string; key: string; uid: string }>()
  const [name, input] = useState('')
  const [solo, mode] = useState(false)
  const [year, date] = useState(new Date().getFullYear())
  const [pass, pw] = useState('')
  const [copies, options] = useState<Candidate[]>([])
  const [focus, choose] = useState<FileInfo>()
  const [policy, set] = useState<Record<string, Access | ''>>({})
  const [version, select] = useState(0)
  const [backup, protect] = useState('')
  const [repeat, confirm] = useState('')
  const { owner, uid, org, key } = vault.principal
  const { call, local } = vault
  function edit(row?: FileInfo) {
    choose(row)
    set(
      Object.fromEntries(
        (row?.p.grants ?? []).map((g) => [
          g.uid,
          g.access === 'draft' ? ('draft' as const) : ('read' as const),
        ])
      )
    )
    select(row?.p.seq ?? 0)
    protect('')
    confirm('')
  }
  const [blocked, block] = useState<Pointer[]>([])
  async function reload() {
    const state = await vault.list()
    const files: FileInfo[] = []
    const failures: Pointer[] = []
    for (const p of state.files) {
      try {
        const s = await vault.describe(p)
        files.push({ p, name: s.company + ' · ' + s.year })
      } catch (e) {
        if (
          e instanceof RetryLater ||
          e instanceof TypeError ||
          (e instanceof DOMException && e.name === 'TimeoutError')
        )
          throw Error('Verbindung unterbrochen. Bitte später aktualisieren.')
        failures.push(p)
      }
    }
    block(failures)
    display(files)
    show(state)
    edit()
  }
  useEffect(() => {
    run(reload)
  }, [])
  async function add(s: State) {
    await vault.commit(s)
    input('')
    pw('')
    options([])
    await reload()
  }
  async function member(person?: string) {
    const who = person ?? crypto.randomUUID()
    const secret = await memberKey(key, org, who)
    const { code } = await call<{ code: string }>(person ? 'resetMember' : 'invite', {
      uid: who,
      verifier: person ? undefined : (await signer(secret, org, who)).verifier,
    })
    give({ code, key: secret, uid: who })
    await reload()
  }
  const team = index?.users.filter((u) => !u.owner) ?? []
  const p = focus?.p
  return (
    <>
      <div className="vk-title">
        <div>
          <small>{local ? 'DIESES GERÄT' : org}</small>
          <h1>Meine Firmen</h1>
        </div>
        <Button disabled={busy} onClick={() => run(reload)}>
          Aktualisieren
        </Button>
      </div>
      <p>
        {owner ? 'Inhaber' : 'Teammitglied'} · {uid.slice(0, 8)} ·{' '}
        {local ? 'Lokal verschlüsselt' : 'Verschlüsselte Synchronisierung'}
      </p>
      {error}
      <div className="vk-grid">
        <div>
          <section>
            <h2>Arbeitsbereiche</h2>
            {busy && <p role="status">Arbeitsstände werden geprüft …</p>}
            {index && rows.length === 0 && (
              <p>
                {owner
                  ? 'Lege die erste Firma an oder importiere die Kopie einer Sicherung.'
                  : 'Für dein Konto ist noch keine Firma freigegeben.'}
              </p>
            )}
            {blocked.map((p) => (
              <section key={p.box} role="alert">
                <strong>
                  Stand gesperrt · {p.box} · Version {p.seq}
                </strong>
                <p>
                  Der Stand konnte nicht bestätigt werden. Erst aktualisieren und Sicherungsnachweis
                  vergleichen. Die Sperre des Originals bleibt bestehen.
                </p>
                <code>{p.digest}</code>
                {owner && (
                  <Button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const s = await vault.load(p, p.seq)
                        if (
                          window.confirm(
                            s.company +
                              ' · ' +
                              s.year +
                              ' · Stand ' +
                              p.seq +
                              ' · ' +
                              p.digest +
                              ' als getrennte Kopie ohne Freigaben wiederherstellen?'
                          )
                        )
                          await add(s)
                      })
                    }
                  >
                    Als separate Kopie wiederherstellen
                  </Button>
                )}
              </section>
            ))}
            {rows.map((row) => (
              <div className="vk-file" key={row.p.box}>
                <button
                  disabled={busy}
                  className="vk-company"
                  onClick={() => run(async () => open(await vault.open(row.p, () => open(), lock)))}
                >
                  <b>{row.name}</b>
                  <small>
                    Stand {row.p.seq} ·{' '}
                    {owner
                      ? 'Inhaber'
                      : row.p.grants.some((g) => g.uid === uid && g.access === 'draft')
                        ? 'Entwürfe'
                        : 'Lesen'}
                  </small>
                </button>
                {owner && (
                  <Button disabled={busy} onClick={() => edit(row)}>
                    Verwalten
                  </Button>
                )}
              </div>
            ))}
          </section>
          {!local && (
            <Proposals rows={index?.suggestions ?? []} files={rows} vault={vault} reload={reload} />
          )}
          {owner && !local && (
            <details>
              <summary>Team · {team.length} Zugänge</summary>
              <p>Neue Konten haben zunächst keinen Zugriff. Vergib Rechte bei der jeweiligen Firma.</p>
              <Button disabled={busy} onClick={() => run(() => member())}>
                Teammitglied einladen
              </Button>
              {invite && (
                <>
                  <Secret
                    title={'Konto ' + invite.uid.slice(0, 8)}
                    code={invite.code}
                    clear={() => give(undefined)}
                  />
                  <details>
                    <summary>Persönlichen Schlüssel anzeigen</summary>
                    <code>{invite.key}</code>
                  </details>
                </>
              )}
              {team.map((u) => (
                <section key={u.uid}>
                  <b>
                    {u.uid.slice(0, 8)} · {u.blocked ? 'Gesperrt' : u.enrolled ? 'Aktiv' : 'Eingeladen'}
                  </b>
                  <p>
                    {index?.files
                      .filter((p) => p.grants.some((g) => g.uid === u.uid))
                      .map(
                        (p) => rows.find((r) => r.p.box === p.box)?.name ?? 'Gesperrte Firma · ' + p.box
                      )
                      .join(', ') || 'Kein Zugriff'}
                  </p>
                  <Button
                    disabled={busy || u.blocked}
                    onClick={() =>
                      run(async () => {
                        if (
                          window.confirm(
                            'Einmalcode neu ausstellen? Beim Einlösen werden alle bisherigen Passkeys dieses Kontos ersetzt.'
                          )
                        )
                          await member(u.uid)
                      })
                    }
                  >
                    Zugang erneuern
                  </Button>
                  <Button
                    disabled={busy || u.blocked}
                    onClick={() =>
                      run(async () => {
                        if (
                          window.confirm(
                            'Konto sofort dauerhaft sperren? Anschließend Firmenrechte neu speichern, um die Schlüssel zu erneuern.'
                          )
                        ) {
                          await call('block', { uid: u.uid })
                          give(undefined)
                          await reload()
                        }
                      })
                    }
                  >
                    Sofort sperren
                  </Button>
                  <Button
                    disabled={busy || index?.files.some((p) => p.grants.some((g) => g.uid === u.uid))}
                    onClick={() =>
                      run(async () => {
                        if (window.confirm('Konto entfernen?')) {
                          await call('revoke', { uid: u.uid })
                          give(undefined)
                          await reload()
                        }
                      })
                    }
                  >
                    Konto entfernen
                  </Button>
                </section>
              ))}
            </details>
          )}
          {owner && !local && login.device && (
            <>
              <Networks call={call} />
              <Subscription call={call} />
            </>
          )}
          {owner && !local && login.device && location.protocol === 'https:' && (
            <OwnDomain org={org} call={call} />
          )}
          {!local && <Devices login={login} lock={lock} />}
          {!local && owner && index ? (
            <Reports admin={false} org={org} call={call} tickets={index.tickets} reload={reload} />
          ) : (
            <SupportReport />
          )}
        </div>
        {owner && (
          <div>
            {p ? (
              <section>
                <h2>{focus.name}</h2>
                {!local && team.length > 0 && (
                  <>
                    <h3>Firmenrechte</h3>
                    {team.map((u) => (
                      <label key={u.uid}>
                        Konto {u.uid.slice(0, 8)}
                        <select
                          disabled={u.blocked}
                          value={u.blocked ? '' : (policy[u.uid] ?? '')}
                          onChange={(e) => set({ ...policy, [u.uid]: e.target.value as Access | '' })}
                        >
                          <option value="">Kein Zugriff</option>
                          <option value="read">Lesen</option>
                          <option value="draft">Lesen und Entwürfe vorschlagen</option>
                        </select>
                      </label>
                    ))}
                    <p>
                      Jede Änderung erneuert den Firmenschlüssel und verwirft offene Teamvorschläge
                      dieser Firma. Bereits gelesene Daten bleiben beim Empfänger.
                    </p>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const changes = team.flatMap((u) => {
                            const access = u.blocked ? undefined : policy[u.uid]
                            return access ? [{ uid: u.uid, access }] : []
                          })
                          await vault.commit(await vault.load(p), p, changes)
                          await reload()
                        })
                      }
                    >
                      Rechte speichern
                    </Button>
                  </>
                )}
                <h3>Automatische Sicherungen</h3>
                <p>
                  Die letzten 20 gespeicherten Stände sind als Kopie wiederherstellbar. Sichere wichtige
                  Stände zusätzlich außerhalb des Geräts.
                </p>
                <label>
                  {!local &&
                    version &&
                    !(version === p.seq
                      ? p.signature
                      : p.history?.find((h) => h.seq === version)?.signature) && (
                      <p>Altstand ohne Inhabersignatur. Herkunft anhand der Sicherung prüfen.</p>
                    )}
                  Arbeitsstand
                  <select value={version} onChange={(e) => select(Number(e.target.value))}>
                    {Array.from({ length: Math.min(20, p.seq) }, (_, i) => (
                      <option key={i} value={p.seq - i}>
                        Stand {p.seq - i}
                        {i === 0 ? ' · aktuell' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  disabled={busy}
                  onClick={() => run(async () => add(await vault.load(p, version)))}
                >
                  Als neue Kopie wiederherstellen
                </Button>
                <details>
                  <summary>Verschlüsselte OB3-Datei sichern</summary>
                  <p>
                    {local ? 'Ins Hosting wechseln' : 'Lokal weiterarbeiten'} · Diese Datei enthält das
                    gewählte Firmenjahr mit allen gespeicherten Belegen. Passkeys, Zugriffsrechte und
                    frühere Tresorstände bleiben am bisherigen Ort.
                  </p>
                  <p>
                    {local
                      ? 'Öffne anschließend deine Kundensubdomain und wähle „Vorhandene Sicherung importieren“.'
                      : 'Öffne in der lokalen App den Tresor und wähle „Vorhandene Sicherung importieren“. Die gehostete Kopie bleibt bestehen.'}
                  </p>
                  <label>
                    Eigenes Passwort (mindestens 14 Zeichen)
                    <input
                      autoComplete="new-password"
                      type="password"
                      value={backup}
                      onChange={(e) => protect(e.target.value)}
                    />
                  </label>
                  <label>
                    Wiederholen
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={repeat}
                      onChange={(e) => confirm(e.target.value)}
                    />
                  </label>
                  <Button
                    disabled={busy || backup.trim().length < 14 || backup !== repeat}
                    onClick={() =>
                      run(async () => {
                        download(
                          await encryptBackup(await vault.load(p, version), backup),
                          'OpenBilanz-Stand-' + version + '.ob3',
                          'application/octet-stream'
                        )
                        protect('')
                        confirm('')
                      })
                    }
                  >
                    Verschlüsselte Datei speichern
                  </Button>
                </details>
                <Button onClick={() => edit()}>Zurück</Button>
              </section>
            ) : (
              <>
                <section>
                  <h2>Neue Firma</h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      run(() => add(empty(name.trim(), year, solo ? 'solo' : 'capital')))
                    }}
                  >
                    <label>
                      Firmenname
                      <input
                        autoComplete="off"
                        value={name}
                        onChange={(e) => input(e.target.value)}
                        required
                        maxLength={150}
                      />
                    </label>
                    <label>
                      Profil
                      <select
                        value={solo ? 'solo' : 'capital'}
                        onChange={(e) => mode(e.target.value === 'solo')}
                      >
                        <option value="capital">GmbH / UG</option>
                        <option value="solo">Einzelunternehmen</option>
                      </select>
                    </label>
                    <label>
                      Kalenderjahr
                      <input
                        type="number"
                        value={year}
                        min="1900"
                        max="2200"
                        onChange={(e) => date(Number(e.target.value))}
                        required
                      />
                    </label>
                    <Button type="submit" className="primary" disabled={busy || !name.trim()}>
                      Firma anlegen
                    </Button>
                  </form>
                </section>
                <details>
                  <summary>Vorhandene Sicherung importieren</summary>
                  <h3>{local ? 'Vom Hosting auf dieses Gerät' : 'Vom Gerät ins Hosting'}</h3>
                  <p>
                    {local
                      ? 'Lade im gehosteten Tresor unter „Verwalten“ eine verschlüsselte OB3-Datei herunter.'
                      : 'Sichere das Firmenjahr lokal unter „Datensicherung“ oder im Tresor unter „Verwalten“ als verschlüsselte OB3-Datei.'}{' '}
                    Du brauchst das Dateipasswort. Wiederhole den Vorgang für jedes Firmenjahr.
                  </p>
                  <p>
                    Die Datei wird hier auf dem Gerät gelesen. Nur die ausgewählte Kopie wird
                    verschlüsselt gespeichert.
                  </p>
                  <label>
                    Dateipasswort (optional)
                    <input
                      type="password"
                      autoComplete="off"
                      value={pass}
                      onChange={(e) => pw(e.target.value)}
                    />
                  </label>
                  <input
                    aria-label="Sicherungsdatei"
                    type="file"
                    accept=".json,.ob3,.obz"
                    disabled={busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      options([])
                      if (file)
                        run(async () => {
                          if (!local && file.size > 25000000)
                            throw Error('Für Hosting zu groß. In einen lokalen Tresor importieren.')
                          if (
                            local &&
                            file.size > 25000000 &&
                            !window.confirm(
                              'Große Sicherung. Zum Öffnen wird zusätzlicher Arbeitsspeicher benötigt. Fortfahren?'
                            )
                          )
                            return
                          try {
                            options(await preview(new Uint8Array(await file.arrayBuffer()), pass))
                          } catch {
                            throw Error(
                              'Sicherung konnte nicht geöffnet werden. Prüfe Dateipasswort und Dateiformat.'
                            )
                          } finally {
                            pw('')
                          }
                        })
                    }}
                  />
                  {copies.map((s, i) => (
                    <div className="vk-transfer" key={i}>
                      {s.details && (
                        <>
                          <b>
                            {s.details.year} · {s.details.entries} Buchungen · {s.details.documents}{' '}
                            Belege
                          </b>
                          <p>{s.details.invoices} Rechnungen</p>
                        </>
                      )}
                      {!s.blocked && (
                        <p>
                          Ziel · {local ? 'Lokaler Tresor auf diesem Gerät' : org}. Es entsteht eine
                          neue Kopie ohne Teamfreigaben. Die bisherigen Daten bleiben erhalten und
                          werden nicht synchronisiert.
                        </p>
                      )}
                      {s.issues.length > 0 && (
                        <p>
                          Korrigiere fehlende Datumsangaben zuerst in der lokalen App und exportiere die
                          geprüfte Kopie erneut.
                        </p>
                      )}
                      <Button
                        disabled={busy || !!s.blocked || s.issues.length > 0}
                        onClick={() =>
                          run(async () => {
                            const state = s.prepare()
                            if (
                              rows.some((row) => row.name === state.company + ' · ' + state.year) &&
                              !window.confirm(
                                'Dieses Firmenjahr existiert bereits. Weitere unabhängige Kopie anlegen?'
                              )
                            )
                              return
                            await add(state)
                          })
                        }
                      >
                        {s.title}
                        {s.blocked
                          ? ''
                          : s.issues.length
                            ? ' · Datumsprüfung erforderlich'
                            : ' als Kopie übernehmen'}
                      </Button>
                    </div>
                  ))}
                </details>
              </>
            )}
          </div>
        )}
      </div>
    </>
  )
}
