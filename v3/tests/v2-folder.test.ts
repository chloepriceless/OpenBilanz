import { it, expect } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { folderBook } from '../packages/database/v2-folder.ts'
import { importSource } from '../apps/server/import-source.ts'
import { preview } from '../packages/database/migration.ts'
const item = (path: string, value: unknown) => ({
  path,
  read: async () => new TextEncoder().encode(JSON.stringify(value)),
})
const firm = { name: 'Alt GmbH', rechtsform: 'GmbH' }
const a = { art: 'JAHRESABSCHLUSS', stichtag: '2025-12-31', id: 'a', buchungen: [] }
const index = item('mandanten.json', [{ id: 'm' }, { id: 'n' }])

it('liest das alte Einfirmenlayout und übergeht es nach Umstellung auf den Mandantenindex', async () => {
  const old = [item('unternehmen.json', firm), item('abschluesse/a.json', a)]
  expect((await folderBook(old)).unternehmen[0]).toMatchObject({ ...firm, mandantId: 'standard' })
  const book = await folderBook([
    ...old,
    index,
    item('mandanten/m/unternehmen.json', firm),
    item('mandanten/m/abschluesse/a.json', a),
    item('mandanten/n/abschluesse/a.json', a),
    item('mandanten/n/abschluesse/b.json', { ...a, id: 'b', vorjahrId: 'a' }),
    item('.backup-pre-mandanten-0/unternehmen.json', firm),
  ])
  expect(book.unternehmen).toHaveLength(1)
  expect(book.abschluesse.map((x) => x.id)).toEqual(['a', 'n-a', 'b'])
  expect(book.abschluesse[2].vorjahrId).toBe('n-a')
})
it('bricht bei einer offenen Rechnung, unklarer Zuordnung oder doppelter ID in einer Firma ab', async () => {
  await expect(folderBook([index, item('mandanten/n/rechnung.pending', {})])).rejects.toThrow(
    /Rechnung/
  )
  await expect(folderBook([item('mandanten/n/unternehmen.json', firm)])).rejects.toThrow(
    /mandanten.json/
  )
  await expect(
    folderBook([index, item('mandanten/n/unternehmen.json', { ...firm, mandantId: 'm' })])
  ).rejects.toThrow(/Verzeichnis/)
  await expect(
    folderBook([
      index,
      item('mandanten/m/abschluesse/a.json', a),
      item('mandanten/m/abschluesse/b.json', a),
    ])
  ).rejects.toThrow(/Doppelte/)
})
it('liest eine Kopie des Serverordners für inspect und restore ohne Änderung der Quelle', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ob-v2-import-'))
  try {
    await mkdir(join(dir, 'mandanten/m/abschluesse'), { recursive: true })
    const file = join(dir, 'mandanten/m/abschluesse/a.json')
    await writeFile(join(dir, 'mandanten.json'), '[{"id":"m"}]')
    await writeFile(join(dir, 'mandanten/m/unternehmen.json'), JSON.stringify(firm))
    await writeFile(file, JSON.stringify(a))
    const candidates = await preview(await importSource(dir), '', 'last')
    expect(candidates.at(-1)?.prepare().yearFiles?.abschluesse).toEqual([{ ...a, mandantId: 'm' }])
    expect(await readFile(file, 'utf8')).toBe(JSON.stringify(a))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
