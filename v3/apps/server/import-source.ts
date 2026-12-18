import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { folderBook, type FolderEntry } from '../../packages/database/v2-folder.ts'

export async function importSource(path: string) {
  if (!(await stat(path)).isDirectory()) return readFile(path)
  const files: FolderEntry[] = []
  async function visit(dir: string) {
    for (const entry of (await readdir(join(path, dir), { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      const key = dir + entry.name
      if (entry.isSymbolicLink()) throw Error('Verknüpfungen im V2-Datenordner prüfen.')
      if (entry.isDirectory() && /^(?:mandanten(?:\/[^/]+(?:\/abschluesse)?)?|abschluesse)$/.test(key))
        await visit(key + '/')
      if (entry.isFile()) files.push({ path: key, read: () => readFile(join(path, key)) })
    }
  }
  await visit('')
  return new TextEncoder().encode(JSON.stringify(await folderBook(files)))
}
