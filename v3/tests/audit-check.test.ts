import { it, expect } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { change } from '../packages/core/index.ts'
import { empty, schema, type Action } from '../packages/core/schema.ts'
import { evidence } from '../packages/accounting/seal.ts'
import { auditZip } from '../packages/reporting/audit.ts'
import { receiptBytes } from './receipt.ts'
import { olderSnapshot, post } from './postings.ts'

const python = process.platform === 'win32' ? 'python' : 'python3'
const available = spawnSync(python, ['--version']).status === 0
it.skipIf(!available)(
  'prüft das Paket außerhalb der Anwendung und zählt nur unterschiedliche Monatsreferenzen',
  async () => {
    const folder = mkdtempSync(join(tmpdir(), 'ob3-pruefung-'))
    try {
      let s = empty('Außenprüfung GmbH', 2024)
      function act(a: Action) {
        s = schema.parse(change(s, a, { name: 'Lena', tenant: 't', role: 'owner' }))
      }
      const booking = {
        date: '2024-01-03',
        text: 'Fremdbeleg',
        debit: '6815',
        credit: '1800',
        cents: 11900,
      }
      act({
        type: 'document',
        payload: {
          ...receiptBytes('Archiv'),
          name: 'Büro.pdf',
          mime: 'application/pdf',
          text: 'Suchhilfe',
        },
      })
      const id = s.documents[0].id
      act({ type: 'verifyReceiptText', id, text: 'Bestätigt\nZweite Seite', confirm: true })
      act({
        type: 'booking',
        payload: {
          ...booking,
          document: id,
          taxRate: 19,
          receiptDate: '2023-12-29',
          receiptReference: 'A-0099',
        },
      })
      act({ type: 'approve', id: s.drafts[0].id })
      act({ type: 'fileVat', period: '2024-01', date: '2024-02-05', confirm: true, reported83: -1900 })
      act({ type: 'reverseEntry', id: s.entries[0].id, date: '2024-02-01', reason: 'Doppelt erfasst' })
      s = post(s, { ...booking, date: '2024-02-26', text: 'Zweiter Monat' })
      act({ type: 'closeMonth', month: 3 })
      act({ type: 'closeMonth', month: 4 })
      act({ type: 'reopenMonth', month: 4 })
      for (const month of [2, 1]) act({ type: 'finalizeMonth', month, confirm: true })
      const original = await auditZip(s)
      const refs = s.seals.map((seal) => {
        const f = join(folder, seal.month + '.json')
        writeFileSync(f, JSON.stringify({ hash: seal.hash, journal: evidence(s, seal) }))
        return f
      })
      const run = (bytes: Uint8Array, ...sources: string[]) => {
        const file = join(folder, 'Paket.zip')
        writeFileSync(file, bytes)
        return spawnSync(
          python,
          [
            'scripts/audit-check.py',
            file,
            ...sources.flatMap((f) => (f === '--require-references' ? [f] : ['--reference', f])),
          ],
          { encoding: 'utf8' }
        )
      }
      const clean = run(original, ...refs)
      expect(clean.status, clean.stderr).toBe(0)
      expect(clean.stdout).toContain('2 / 2')
      expect(clean.stdout).toContain('Voranmeldungen mit Änderungsnachweis · 1 / 1')
      expect(run(original, refs[0]).stdout).toContain('Ohne externe Referenz · 2024-01')
      expect(run(original, '--require-references', ...refs).status).toBe(0)
      expect(run(original, '--require-references', refs[0]).status).not.toBe(0)
      expect(run(original, '--require-references').status).not.toBe(0)
      expect(run(original, refs[1], refs[1]).status).not.toBe(0)
      const alter = (path: string, from: string, to: string) => {
        const files = unzipSync(original)
        const source = strFromU8(files[path])
        expect(source).toContain(from)
        files[path] = strToU8(source.replace(from, to))
        const manifest = JSON.parse(strFromU8(files['Manifest.json']))
        manifest.sha256[path] = createHash('sha256').update(files[path]).digest('hex')
        files['Manifest.json'] = strToU8(JSON.stringify(manifest))
        return zipSync(files)
      }
      const [, base, tax, undo, undoTax] = strFromU8(unzipSync(original)['Journal.csv']).split('\r\n')
      const reversed = (line: string, start: string, replacement: string) => {
        expect(line).toContain(start)
        return alter('Journal.csv', line, line.replace(start, replacement))
      }
      for (const changed of [
        alter('Journal.csv', 'Fremdbeleg', 'Ersatz'),
        alter('Journal.csv', 'Belege/000001.pdf', 'Belege/000009.pdf'),
        alter('Monatsstatus.csv', '"2024-03";0;"ja"', '"2024-03";0;"nein"'),
        alter('Belegtexte/000001-1.txt', 'Zweite Seite', 'Andere Seite'),
        alter('Belegtexte.csv', 'Lena', 'Unbekannt'),
        alter('Aenderungen.csv', 'Lena', 'Unbekannt'),
        alter('Meldungen.csv', '-19,00', '-19,01'),
        alter('Voranmeldungen.csv', '-19,00', '-19,01'),
        alter('Voranmeldungen.csv', '2024-02-05', '2024-02-06'),
        alter('Journal.csv', '"EUR"', '"USD"'),
        alter('Journal.csv', '"Lena"', '"Ersatz"'),
        ...[base, tax, undo, undoTax].map((line) => reversed(line, ';19;', ';7;')),
        reversed(tax, ';"' + s.entries[0].id + '";19;', ';;19;'),
        reversed(undoTax, ';"' + s.entries[2].id + '";19;', ';;19;'),
        alter('Journal.csv', 'A-0099', 'A-0098'),
        alter('Journal.csv', '2023-12-29', '2023-12-30'),
        alter('Journal.csv', '"Steueranteil zu ', '"Anderer Bezug '),
        alter('Aenderungen.csv', 'Fremdbeleg', 'Anderer Text'),
      ]) {
        const changedResult = run(changed, ...refs)
        expect(changedResult.status, changedResult.stdout).not.toBe(0)
        expect(changedResult.stderr).toMatch(/Prüfung abgebrochen/)
      }
      // Only the net posting gets a new change record when attaching a
      // document to a split imported from before the change log.
      s = empty('Bestand GmbH', 2024)
      act({ type: 'booking', payload: { ...booking, taxRate: 7 } })
      act({ type: 'approve', id: s.drafts[0].id })
      s = olderSnapshot(s)
      act({
        type: 'document',
        payload: { ...receiptBytes('Neu'), name: 'Neu.pdf', mime: 'application/pdf', text: '' },
      })
      act({ type: 'link', id: s.entries[0].id, document: s.documents[0].id })
      const late = run(await auditZip(s))
      expect(late.status, late.stderr).toBe(0)
      act({
        type: 'reverseEntry',
        id: s.entries[0].id,
        date: '2024-02-01',
        reason: 'Doppelter Eingang',
      })
      act({ type: 'finalizeMonth', month: 2, confirm: true })
      const partial = run(await auditZip(s))
      expect(partial.status, partial.stderr).toBe(0)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  },
  // The positive and negative checks start a separate Python process for each ZIP.
  60_000
)
