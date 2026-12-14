import { originalBackup } from '../../packages/database/migration.ts'
import { useState } from 'react'
import { Button, download } from '../../packages/ui/index.tsx'
import { encryptBackup } from '../../packages/database/encrypted-backup.ts'
import type { State } from '../../packages/core/schema.ts'

export function Backup({ state }: { state: State }) {
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const ready = password.trim().length >= 14 && password === repeat && !busy
  const save = async (original = false) => {
    if (!ready) return
    setBusy(true)
    setError(false)
    try {
      const file = original
        ? await originalBackup(state, password)
        : await encryptBackup(state, password)
      download(file.slice(), original ? 'Ursprung.obz' : 'OpenBilanz.ob3', 'application/octet-stream')
      setPassword('')
      setRepeat('')
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <p>
        Schütze die Sicherungsdatei mit einer langen, eigenen Passphrase. Ohne sie lässt sich die Datei
        nicht wiederherstellen. Der Arbeitsbereich selbst bleibt unverändert.
      </p>
      <label>
        Neues Sicherungspasswort (mindestens 14 Zeichen)
        <input
          type="password"
          autoComplete="new-password"
          value={password}
          disabled={busy}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <label>
        Sicherungspasswort wiederholen
        <input
          type="password"
          autoComplete="new-password"
          value={repeat}
          disabled={busy}
          onChange={(e) => setRepeat(e.target.value)}
        />
      </label>
      {repeat && password !== repeat && <small>Die Passwörter stimmen noch nicht überein.</small>}
      {error && (
        <p role="alert">
          Verschlüsselung fehlgeschlagen. Prüfe, ob du HTTPS oder localhost verwendest.
        </p>
      )}
      <Button disabled={!ready} onClick={() => save()}>
        {busy ? 'Verschlüsseln …' : 'Verschlüsselte Sicherung herunterladen'}
      </Button>
      {state.original && (
        <Button disabled={!ready} onClick={() => save(true)}>
          Ursprünglichen Abschluss verschlüsselt als OBZ sichern
        </Button>
      )}
      <details>
        <summary>Unverschlüsselter JSON-Export</summary>
        <p>Diese Datei enthält alle Belege und Daten im Klartext. Bewahre sie geschützt auf.</p>
        <Button onClick={() => download(JSON.stringify(state), 'OpenBilanz-' + state.year + '.json')}>
          JSON ohne Passwort herunterladen
        </Button>
      </details>
    </>
  )
}
