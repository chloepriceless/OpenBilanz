import { open, constants } from 'node:fs/promises'
import { decryptBackup } from '../../packages/database/encrypted-backup.ts'
import type { Store } from '../../packages/core/index.ts'

// Read a deliberately exported snapshot. No HTTP, vault token, or live database.
export async function backupReader(file: string, passwordFile: string | undefined): Promise<Store> {
  if (!passwordFile) throw Error('OB_MCP_PASSWORD_FILE setzen.')
  async function bytes(path: string, limit: number, privateFile: boolean) {
    const f = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const info = await f.stat()
      if (!info.isFile() || info.size > limit) throw Error('Datei oder Dateigröße prüfen.')
      if (
        privateFile &&
        process.platform !== 'win32' &&
        (info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0)
      )
        throw Error('Passwortdatei nur für den aktuellen Benutzer freigeben (0600).')
      return await f.readFile()
    } finally {
      await f.close()
    }
  }
  const pass = await bytes(passwordFile, 4096, true)
  try {
    const state = await decryptBackup(
      await bytes(file, 256 * 1024 * 1024, false),
      pass.toString('utf8').replace(/\r?\n$/, '')
    )
    return {
      read: async (tenant) => (tenant === 'backup' ? structuredClone(state) : null),
      save: async () => {
        throw Error('OB3 ist schreibgeschützt.')
      },
    }
  } catch {
    throw Error('Lokale OB3-Datei oder Passwort prüfen.')
  } finally {
    pass.fill(0)
  }
}
