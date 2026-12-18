import { matchesProof } from '../../packages/accounting/seal.ts'
import { Backup } from './backup.tsx'
import { SupportReport } from './support.tsx'
import { useState } from 'react'
import { Button, download, money } from '../../packages/ui/index.tsx'
import {
  preview,
  type Candidate,
  comparison,
  migrationNotes,
} from '../../packages/database/migration.ts'
import { empty, id, type State } from '../../packages/core/schema.ts'
export function Workspace({
  openNative,
  s,
  accounts,
  server,
  rescue,
  changeProfile,
  open: enter,
  connect,
}: {
  openNative: () => void
  s?: State
  server: boolean
  rescue: (key: string) => Promise<unknown>
  accounts: string[]
  changeProfile?: import('./forms.tsx').Save
  open: (key: string, s?: State) => Promise<void>
  connect: (token: string) => Promise<void>
}) {
  const open = async (key: string, initial?: State) => {
    if (
      server &&
      !window.confirm(
        (initial ? initial.company + ' · ' + initial.year : key) +
          ' · Serveransicht verlassen und lokal in diesem Browser ohne Tresor fortfahren?'
      )
    )
      return
    await enter(key, initial)
  }
  const [profile, selectProfile] = useState<State['profile']>('capital')
  const options = (
    <>
      <option value="capital">Kapitalgesellschaft (GmbH, UG)</option>
      <option value="solo">Einzelunternehmen / selbstständig</option>
    </>
  )
  const [name, setName] = useState(''),
    [year, setYear] = useState(new Date().getFullYear()),
    [password, setPassword] = useState(''),
    [choices, setChoices] = useState<Candidate[]>([]),
    [message, setMessage] = useState(''),
    [token, setToken] = useState('')
  const run = (task: () => Promise<unknown>) => {
    setMessage('')
    task().catch(() => setMessage('Vorgang fehlgeschlagen. Zugang, Passwort und Dateiformat prüfen.'))
  }
  return (
    <>
      {message && <p role="alert">{message}</p>}
      {s && changeProfile && (
        <label>
          Aktuelles Profil · {s.company}
          <select
            value={s.profile}
            onChange={(e) => {
              const profile = e.target.value as State['profile']
              run(() => changeProfile({ type: 'profile', profile }))
            }}
          >
            {options}
          </select>
          <small>
            Das Profil steuert Steuervorschau und Fristen. Buchungen und ausgestellte Dokumente bleiben
            unverändert.
          </small>
        </label>
      )}
      <Button onClick={openNative}>V2-Datei öffnen</Button>
      <h3>Arbeitsbereich wechseln</h3>
      <Button onClick={() => run(() => open('demo'))}>Beispieldaten · Änderungen verwerfen</Button>
      {accounts.map((a) => (
        <Button key={a} onClick={() => run(() => open(a))}>
          {a.split(' · ').slice(1).join(' · ')}
        </Button>
      ))}
      {accounts.length > 0 && (
        <details>
          <summary>Lokale Daten retten</summary>
          <p>
            Nur für beschädigte Arbeitsbereiche. Enthält alle Daten im Klartext ohne Prüfung. Geschützt
            aufbewahren.
          </p>
          {accounts.map((a) => (
            <Button
              key={a}
              onClick={() =>
                run(async () => {
                  if (
                    !window.confirm('Ungeprüfte Rohdaten dieser Firma unverschlüsselt herunterladen?')
                  )
                    return
                  const raw = await rescue(a)
                  if (!raw) throw Error('Keine Daten gefunden')
                  download(JSON.stringify(raw), 'OpenBilanz-Rettung.json')
                })
              }
            >
              Rohdaten · {a.split(' · ').slice(1).join(' · ') || a}
            </Button>
          ))}
        </details>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run(() => open(id() + ' · ' + name + ' · ' + year, empty(name, year, profile)))
        }}
      >
        <h3>Lokale Firma anlegen</h3>
        <label>
          Profil für neuen Arbeitsbereich
          <select value={profile} onChange={(e) => selectProfile(e.target.value as State['profile'])}>
            {options}
          </select>
        </label>
        {profile === 'solo' && (
          <small>
            Für eigene Angebote, Rechnungen und Buchungen. Mit EÜR-Arbeitsübersicht. Ohne persönliche
            Steuerberechnung oder automatische Steuerfristen.
          </small>
        )}
        <label>
          {profile === 'solo' ? 'Vollständiger Name oder Geschäftsname' : 'Firmenname'}
          <input required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Kalenderjahr
          <input
            required
            type="number"
            min="1900"
            max="2200"
            value={year}
            onChange={(e) => setYear(+e.target.value)}
          />
        </label>
        <Button className="primary" type="submit">
          Im Browser anlegen
        </Button>
      </form>
      <a className="underline" href="?tresor">
        Separaten verschlüsselten Tresor auf diesem Gerät öffnen
      </a>
      <SupportReport />
      <h3>Datensicherung</h3>
      <p>
        Für den Wechsel ins Hosting je Firmenjahr eine verschlüsselte OB3-Datei herunterladen und auf
        der eigenen Kundensubdomain unter „Vorhandene Sicherung importieren“ einlesen. Für den Rückweg
        die Datei im gehosteten Tresor unter „Verwalten“ sichern und hier oder im lokalen Tresor
        einlesen.
      </p>
      {s && <Backup state={s} />}
      <h3>Sicherung einlesen</h3>
      <label>
        Passwort für verschlüsselte OB3 oder OBZ
        <input
          type="password"
          autoComplete="off"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <label>
        OB3, OBZ oder JSON prüfen
        <input
          type="file"
          accept=".ob3,.obz,.json"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.currentTarget.value = ''
            setChoices([])
            if (file)
              run(async () => {
                try {
                  setChoices(await preview(new Uint8Array(await file.arrayBuffer()), password, true))
                } catch (error) {
                  if (!(error instanceof Error) || error.name !== 'ZodError') throw error
                  setMessage(
                    'Sicherung abgewiesen. Datenformat, Rechnungsdaten oder Prüfkette sind nicht konsistent. Bitte die unveränderte Sicherung und den getrennt aufbewahrten Journalnachweis prüfen.'
                  )
                } finally {
                  setPassword('')
                }
              })
          }}
        />
      </label>
      {choices.map((candidate, i) => (
        <ImportChoice key={i} candidate={candidate} open={open} run={run} />
      ))}
      <h3>Eigener Server</h3>
      <p>
        Verbindet ausschließlich mit der API dieser Installation. Der Schlüssel bleibt im
        Arbeitsspeicher.
      </p>
      <input
        type="password"
        placeholder="Zugangsschlüssel"
        aria-label="Zugangsschlüssel"
        value={token}
        onChange={(e) => setToken(e.target.value)}
      />
      <Button disabled={!token} onClick={() => run(() => connect(token))}>
        Verbinden
      </Button>
    </>
  )
}

function ImportChoice({
  candidate,
  open,
  run,
}: {
  candidate: Candidate
  open: (key: string, s?: State) => Promise<void>
  run: (task: () => Promise<unknown>) => void
}) {
  const [dates, correct] = useState<Record<number, string>>({})
  const [ready, setReady] = useState<State>()
  const [error, warn] = useState('')
  const [proof, verify] = useState<'reading' | 'valid' | 'invalid'>()
  const c = ready
  if (!c)
    return (
      <div className="note">
        <b>{candidate.title}</b>
        {candidate.notes?.map((t, i) => (
          <p key={i}>{t}</p>
        ))}
        {candidate.issues.map((issue) => (
          <label key={issue.row}>
            {issue.reference} · ungültiges Datum {issue.date}
            {issue.locked ? (
              <p>Festgeschrieben. Bitte Original prüfen.</p>
            ) : (
              <>
                Ersatzdatum nur für die Kopie
                <input
                  type="date"
                  required
                  value={dates[issue.row] || ''}
                  onChange={(e) => correct({ ...dates, [issue.row]: e.target.value })}
                />
              </>
            )}
          </label>
        ))}
        {error && <p role="alert">{error}</p>}
        <Button
          disabled={candidate.blocked || candidate.issues.some((x) => x.locked || !dates[x.row])}
          onClick={() => {
            try {
              const state = candidate.prepare(dates)
              comparison(state)
              setReady(state)
            } catch (e) {
              warn(
                e instanceof Error && e.name !== 'ZodError'
                  ? e.message
                  : 'Abschlussdaten prüfen. Übernahme nicht möglich.'
              )
            }
          }}
        >
          {candidate.archive ? 'Jahresakten prüfen' : 'Übernahme prüfen'}
        </Button>
      </div>
    )
  const diff = comparison(c)
  return (
    <div className="note">
      <b>
        {c.company} · {c.year}
      </b>
      <p>
        {c.yearFiles && !c.yearFiles.connected
          ? candidate.title
          : c.entries.length +
            ' Buchungen · ' +
            c.documents.length +
            ' Belege · ' +
            c.invoices.length +
            ' Rechnungen. '}
        {diff &&
          'Aktiva zuvor ' +
            money(diff.previous * 100) +
            ', im Journal ' +
            money(diff.journal * 100) +
            '. ' +
            (diff.equal
              ? 'Summen und Ergebnis stimmen überein.'
              : 'Abweichung prüfen. V3 zeigt nur das Journal.')}
      </p>
      {migrationNotes(c).map((text, i) => (
        <p key={i}>{text}</p>
      ))}
      {candidate.issues.length > 0 && (
        <>
          <p>{candidate.issues.length} Korrektur(en) im Protokoll der Kopie</p>
          <Button
            onClick={() => {
              verify(undefined)
              setReady(undefined)
            }}
          >
            Zurück
          </Button>
        </>
      )}
      <p>
        Ziel ist eine neue, unverschlüsselte Kopie in diesem Browserprofil. Ein verbundener Server
        bleibt unverändert.
      </p>
      <p>
        {c.seals.length} Festschreibungen. Nur mit einem getrennt gesicherten Nachweis lässt sich ein
        älterer oder ersetzter Datenstand erkennen. Wähle möglichst den neuesten Nachweis.
      </p>
      <label>
        Journalnachweis vergleichen (optional)
        <input
          type="file"
          accept=".json"
          disabled={proof === 'reading'}
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0]
            if (!file) return
            verify('reading')
            try {
              verify(matchesProof(c, JSON.parse(await file.text())) ? 'valid' : 'invalid')
            } catch {
              verify('invalid')
            }
          }}
        />
      </label>
      {proof === 'valid' && <p role="status">Journalnachweis stimmt überein.</p>}
      {proof === 'invalid' && (
        <p role="alert">
          Journalnachweis fehlt in dieser Sicherung oder weicht ab. Bitte Sicherung und Nachweis prüfen.
        </p>
      )}
      <Button
        disabled={proof === 'invalid' || proof === 'reading'}
        onClick={() => run(() => open(id() + ' · ' + c.company + ' · ' + c.year, c))}
      >
        Als separate Kopie importieren
      </Button>
    </div>
  )
}
