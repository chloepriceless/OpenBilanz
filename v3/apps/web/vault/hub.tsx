import { useEffect, useState } from 'react'
import { Button, download } from '../../../packages/ui/index.tsx'
import { empty, type State } from '../../../packages/core/schema.ts'
import { preview, type Candidate } from '../../../packages/database/migration.ts'
import { encryptBackup } from '../../../packages/database/encrypted-backup.ts'
import { memberKey, signer } from '../../../packages/vault/crypto.ts'
import { occupiedSeats } from '../../../packages/vault/tariff.ts'
import type { Access, Index, Pointer } from '../../../packages/vault/types.ts'
import {
  pendingShares,
  teamGrants,
  RetryLater,
  Unconfirmed,
  type Vault,
  type Login,
  type Opened,
} from './client.ts'
import { Proposals } from './proposals.tsx'
import Billing from './billing.tsx'
import { OwnerMail } from './owner-mail.tsx'
import { Subscription } from './subscription.tsx'
import { OwnDomain } from './own-domain.tsx'
import { Networks } from './networks.tsx'
import { Devices, Secret, useTask } from './common.tsx'
import { Reports } from './support.tsx'
import { SupportReport } from '../support.tsx'

type FileInfo = { p: Pointer; name: string }
export function Hub({
  vault,
  direct,
  login,
  open,
  lock,
}: {
  vault: Vault
  direct: boolean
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
    set(Object.fromEntries((row?.p.grants ?? []).map((g) => [g.uid, g.access])))
    select(row?.p.seq ?? 0)
    protect('')
    confirm('')
  }
  const [blocked, block] = useState<Pointer[]>([])
  const [doubts, doubt] = useState<Record<string, Unconfirmed['kind']>>({})
  const startKey = 'ob-vault-start:' + org + ':' + uid
  const [entering, waiting] = useState(direct)
  const [receipt, showReceipt] = useState(
    () => !!(direct && owner && !local && login.device && location.hash === '#abrechnung')
  )
  useEffect(() => {
    if (receipt && !entering && location.hash === '#abrechnung')
      history.replaceState(null, '', location.pathname + location.search)
  }, [receipt, entering])
  const [automatic, prefer] = useState(() => localStorage.getItem(startKey) !== 'choose')
  async function enter(file: Pointer) {
    const workspace = await vault.open(file, () => open(), lock)
    if (automatic) localStorage.setItem(startKey, file.box)
    open(workspace)
  }
  async function reload(onLogin = false) {
    const state = await vault.list()
    let failed = false
    if (onLogin && automatic) {
      const last = localStorage.getItem(startKey)
      const target = last
        ? state.files.find((p) => p.box === last)
        : state.files.length === 1
          ? state.files[0]
          : undefined
      if (target) {
        try {
          await enter(target)
          return
        } catch {
          failed = true
        }
      }
    }
    const files: FileInfo[] = []
    const failures: Pointer[] = []
    const reasons: Record<string, Unconfirmed['kind']> = {}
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
        if (e instanceof Unconfirmed) reasons[p.box] = e.kind
        failures.push(p)
      }
    }
    block(failures)
    doubt(reasons)
    display(files)
    show(state)
    edit()
    if (failed)
      throw Error('Das Firmenjahr konnte nicht automatisch geöffnet werden. Bitte prüfe den Stand.')
  }
  useEffect(() => {
    run(() => reload(direct)).finally(() => waiting(false))
  }, [])
  async function add(s: State) {
    await vault.commit(s)
    input('')
    pw('')
    options([])
    await reload()
  }
  const shared = index?.sharedTeam
  const pending = index ? pendingShares(index) : []
  const warning =
    'Alle aktiven und eingeladenen Teamkonten können in allen Firmen und Jahren lesen, bearbeiten und freigeben. Offene Vorschläge in den betroffenen Firmen verfallen.'
  async function syncTeam(current: Index) {
    try {
      const members = teamGrants(current)
      for (const file of pendingShares(current)) {
        await vault.commit(await vault.load(file), file, members)
      }
    } finally {
      await reload()
    }
  }
  async function member(person?: string) {
    if (!person && shared && !window.confirm(warning + ' Teammitglied einladen?')) return
    const who = person ?? crypto.randomUUID()
    const secret = await memberKey(key, org, who)
    const { code } = await call<{ code: string }>(person ? 'resetMember' : 'invite', {
      uid: who,
      verifier: person ? undefined : (await signer(secret, org, who)).verifier,
    })
    give({ code, key: secret, uid: who })
    if (!person && shared) await syncTeam(await vault.list())
    else await reload()
  }
  async function disableMember(person: string, remove: boolean) {
    const action = remove ? 'entfernen' : 'sperren'
    if (
      !window.confirm(
        'Konto ' +
          person.slice(0, 8) +
          ' sofort dauerhaft ' +
          action +
          '? Betroffene Firmenschlüssel werden erneuert. Offene Vorschläge in diesen Firmen verfallen. Wird der Speicher knapp, gibt das Hosting ältere Sicherungsstände mit dem bisherigen Schlüssel frei. Bereits gelesene Daten bleiben beim Empfänger.'
      )
    )
      return
    give(undefined)
    try {
      await vault.disableMember(person, remove)
    } finally {
      await reload()
    }
  }
  const team = index?.users.filter((u) => !u.owner) ?? []
  const occupied = occupiedSeats(index?.users ?? [])
  const soloPlan = index?.soloSeats !== undefined
  const seats = index?.seats ?? index?.soloSeats
  const full = seats !== undefined && occupied >= seats
  const p = focus?.p
  if (entering) return <p role="status">Arbeitsbereich wird geöffnet …</p>
  if (receipt)
    return (
      <>
        <div className="vk-title">
          <h1>Abrechnung</h1>
          <Button onClick={() => showReceipt(false)}>Meine Firmen</Button>
        </div>
        <Billing call={call} />
      </>
    )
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
            {!!index?.files.length && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={automatic}
                  onChange={(event) => {
                    const enabled = event.target.checked
                    if (enabled) localStorage.removeItem(startKey)
                    else localStorage.setItem(startKey, 'choose')
                    prefer(enabled)
                  }}
                />
                Zuletzt geöffnetes Firmenjahr auf diesem Gerät direkt starten
              </label>
            )}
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
                {doubts[p.box] && (
                  <>
                    <p>
                      {doubts[p.box] === 'unsigned'
                        ? 'Dieser Stand trägt keine Signatur, vermutlich ein Altstand vor OpenBilanz 3.3. Ohne Signatur lässt sich nicht ausschließen, dass der Server einen älteren Stand liefert. Nur übernehmen, wenn Stand und Prüfsumme zu deiner letzten bekannten Fassung passen. Die nächste Speicherung wird wieder signiert.'
                        : 'Die Signatur des aktuellen Stands ist gültig. Seit dem letzten Öffnen auf diesem Gerät fehlen aber Zwischenstände im Versionsnachweis, deshalb ist die lückenlose Kette nicht prüfbar.'}
                    </p>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const kind = doubts[p.box]
                          if (
                            window.confirm(
                              (kind === 'unsigned'
                                ? 'Altstand ohne Signatur übernehmen? Stand '
                                : 'Signierten Stand neu verankern? Stand ') +
                                p.seq +
                                ' · ' +
                                p.digest
                            )
                          ) {
                            vault.confirmHead(p, kind)
                            await reload()
                          }
                        })
                      }
                    >
                      {doubts[p.box] === 'unsigned'
                        ? 'Altstand ohne Signatur übernehmen'
                        : 'Signierten Stand neu verankern'}
                    </Button>
                  </>
                )}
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
                              (shared
                                ? ' als getrennte Kopie für das gesamte Team wiederherstellen?'
                                : ' als getrennte Kopie ohne Freigaben wiederherstellen?')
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
                <button disabled={busy} className="vk-company" onClick={() => run(() => enter(row.p))}>
                  <b>{row.name}</b>
                  <small>
                    Stand {row.p.seq} ·{' '}
                    {owner
                      ? 'Inhaber'
                      : row.p.grants.some((g) => g.uid === uid && g.access === 'write')
                        ? 'Bearbeiten'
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
          {owner && index && pending.length > 0 && (
            <section role="alert">
              <h2>Teamzugriff prüfen</h2>
              <p>
                {pending.length === 1
                  ? 'Bei einem Firmenstand weichen die Freigaben ab.'
                  : 'Bei ' + pending.length + ' Firmenständen weichen die Freigaben ab.'}{' '}
                {warning}
              </p>
              <Button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    if (window.confirm(warning + ' Teamzugriff jetzt aktualisieren?'))
                      await syncTeam(index)
                  })
                }
              >
                Teamzugriff aktualisieren
              </Button>
            </section>
          )}
          {owner && !local && (
            <details>
              <summary>
                Team ·{' '}
                {seats === undefined
                  ? team.length + ' Teamkonten'
                  : occupied +
                    ' von ' +
                    seats +
                    (soloPlan ? ' Solo-Plätzen belegt' : ' Plätzen belegt')}
              </summary>
              {seats !== undefined && (
                <p>
                  Der Inhaber zählt mit. Einladungen reservieren einen Platz bis zur Sperrung oder
                  Entfernung des Kontos. Weitere Passkeys sind kostenlos.
                  {full &&
                    (!soloPlan
                      ? ' Für weitere Personen unter „Hosting und Tarif“ Zusatzbenutzer anfragen.'
                      : seats === 1
                        ? ' Für die Verwaltung unter „Hosting und Tarif“ den zweiten Platz anfragen.'
                        : ' Für weitere Personen unter „Hosting und Tarif“ zu Business wechseln.')}
                </p>
              )}
              <p>Nur das erste Konto kann Teammitglieder einladen, sperren oder entfernen.</p>
              <p>
                „Zugang erneuern“ ersetzt nur die Passkeys. Der persönliche Schlüssel bleibt gleich. Ist
                ein Gerät oder Schlüssel in fremde Hände gelangt, das Konto entfernen und neu einladen.
                Nur dann werden die Firmenschlüssel erneuert.
              </p>
              {shared ? (
                <p>
                  Alle im Team haben vollen Arbeitszugriff auf alle Firmen und Jahre. Individuelle
                  Rechte gibt es bei Professional.
                </p>
              ) : (
                <p>
                  Neue Konten haben zunächst keinen Zugriff. Vergib Rechte bei der jeweiligen Firma.
                </p>
              )}
              <Button
                disabled={busy || !index || full || pending.length > 0}
                onClick={() => run(() => member())}
              >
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
                            'Einmalcode neu ausstellen? Beim Einlösen werden alle bisherigen Passkeys dieses Kontos ersetzt. Der persönliche Schlüssel und die Firmenschlüssel bleiben gleich. Bei Verlust oder Verdacht auf ein fremdes Gerät stattdessen „Konto entfernen“ wählen und neu einladen.'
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
                    onClick={() => run(() => disableMember(u.uid, false))}
                  >
                    Sofort sperren
                  </Button>
                  <Button disabled={busy} onClick={() => run(() => disableMember(u.uid, true))}>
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
              <details>
                <summary>E-Mail und Anmeldelink</summary>
                <OwnerMail call={call} />
              </details>
            </>
          )}
          {owner && !local && login.device && location.protocol === 'https:' && (
            <OwnDomain org={org} call={call} />
          )}
          {!local && <Devices login={login} lock={lock} secret={key} />}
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
                {!local && !shared && team.length > 0 && (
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
                          <option value="write">Voller Arbeitszugriff</option>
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
                {shared && <p>Wiederhergestellte Kopien stehen dem gesamten Team zur Verfügung.</p>}
                <p>
                  Die letzten 20 gespeicherten Stände sind als Kopie wiederherstellbar. Sichere wichtige
                  Stände zusätzlich außerhalb des Geräts.
                  {!local &&
                    ' Reicht der Speicher nach einer Schlüsselerneuerung nicht, gibt das Hosting ältere Stände mit dem vorherigen Firmenschlüssel frei. Der aktuelle Stand bleibt vollständig.'}
                </p>
                <label>
                  {!local &&
                    version &&
                    !(version === p.seq
                      ? p.signature
                      : p.history?.find((h) => h.seq === version)?.signature) && (
                      <p>Altstand ohne Signatur. Herkunft anhand der Sicherung prüfen.</p>
                    )}
                  Arbeitsstand
                  <select value={version} onChange={(e) => select(Number(e.target.value))}>
                    {Array.from({ length: Math.min(20, p.seq - (p.floor ?? 1) + 1) }, (_, i) => (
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
                  {shared && <p>Alle im Team können diese Firma bearbeiten.</p>}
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
                            options(await preview(new Uint8Array(await file.arrayBuffer()), pass, true))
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
                          neue Kopie {shared ? 'für das gesamte Team' : 'ohne Teamfreigaben'}. Die
                          bisherigen Daten bleiben erhalten und werden nicht synchronisiert.
                        </p>
                      )}
                      {s.notes?.map((text, i) => (
                        <p key={i}>{text}</p>
                      ))}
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
