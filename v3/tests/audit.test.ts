import { it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
import { empty } from '../packages/core/schema.ts'
import { change } from '../packages/core/index.ts'
import { auditZip } from '../packages/reporting/audit.ts'
import { auditSelection } from '../packages/reporting/audit-selection.ts'

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const file = (id: string, name: string) => {
  const data = Buffer.from('%PDF-1.7\n' + id + '\n%%EOF')
  return {
    id,
    name,
    hash: sha(data),
    mime: 'application/pdf' as const,
    base64: data.toString('base64'),
    text: 'OCR_PRIVAT',
  }
}
const doc = file('pdf', '../../<script>alert(1)</script>.pdf')
const entry = {
  id: 'a',
  text: '=FORMEL;"Büro"\nMiete',
  date: '2026-01-03',
  cents: 4380,
  debit: '6310',
  credit: '1800',
  locked: false,
  document: 'pdf',
}
const owner = { tenant: 'firma', name: 'Inhaberin', role: 'owner' } as const
function sample() {
  const s = empty('A & B <Test>', 2026, 'solo')
  s.entries.push({ ...entry })
  s.documents.push({ ...doc }, file('zweite', 'Geheim.pdf'))
  s.bank.push({ id: 'privat', date: '2026-02-01', text: 'PRIVATBANK', cents: 500, incoming: false })
  return s
}
it('packt unveränderte Originale einmalig mit sicherem Pfad, EÜR, Jahresjournal und Prüfsummen', async () => {
  const s = sample()
  s.entries.push({ ...entry, id: 'b', date: '2026-12-30' })
  const sealed = change(s, { type: 'finalizeMonth', month: 1, confirm: true }, owner)
  const files = unzipSync(await auditZip(sealed))
  const manifest = JSON.parse(strFromU8(files['Manifest.json']))
  expect(manifest.counts).toMatchObject({ Journal: 2, Belege: 1, EUER: 2, Festschreibungen: 1 })
  expect(manifest.sha256['Nachweise/2026-01.json']).toBe(sealed.seals[0].hash)
  for (const [name, data] of Object.entries(files)) {
    if (name !== 'Manifest.json') expect(manifest.sha256[name]).toBe(sha(data))
    expect(name).not.toContain('..')
    expect(strFromU8(data)).not.toMatch(/Geheim|PRIVATBANK|OCR_PRIVAT/)
  }
  expect(sha(files['Belege/000001.pdf'])).toBe(doc.hash)
  const html = strFromU8(files['Belegverzeichnis.html'])
  expect(html).not.toContain('<script>')
  expect(html.match(/href="Belege\/000001.pdf"/g)).toHaveLength(3)
  expect(strFromU8(files['index.xml'])).toContain('A &amp; B &lt;Test&gt;')
  expect(strFromU8(files['index.xml'])).toContain(
    '<ForeignKey><Name>BelegID</Name><References>Belege</References>'
  )
  const rows = strFromU8(files['Journal.csv'])
  expect(rows.split('\r\n')).toHaveLength(4)
  expect(rows).toContain('\'=FORMEL;""Büro""\\nMiete')
  expect(strFromU8(files['EUERSummen.csv'])).toContain('0,00;87,60;-87,60;0')
  expect(strFromU8(files['Konten.csv'])).toContain('-87,60')
  sealed.entries[0].cents++
  await expect(auditZip(sealed)).rejects.toThrow('Journal')
})
it('berücksichtigt explizit ausgewählte weitere Dokumente und ordnet alte V2-Belege nur per Hash zu', async () => {
  const s = sample()
  s.entries[0].document = undefined
  s.entries[0].proof = doc.name
  s.entries[0].legacyId = 'v2'
  expect(auditSelection(s).missing.length).toBe(1)
  s.original = { firm: {}, closing: { buchungen: [{ id: 'v2', beleg: { sha256: doc.hash } }] } }
  expect(auditSelection(s).missing.length).toBe(0)
  const f = unzipSync(await auditZip(s, new Set(['zweite'])))
  expect(sha(f['Belege/000002.pdf'])).toBe(s.documents[1].hash)
  expect(strFromU8(f['Journal.csv'])).toContain(doc.hash)
  expect(strFromU8(f['Belege.csv'])).toContain('Geheim.pdf')
  s.original.closing.buchungen = [{ id: 'v2' }, { id: 'v2', beleg: { sha256: doc.hash } }]
  expect(auditSelection(s).missing.length).toBe(1)
})
it('bricht bei fehlender, beschädigter oder mehrdeutiger Datei und falschem Jahr ab', async () => {
  const s = sample()
  s.documents[0].hash = 'e'.repeat(64)
  await expect(auditZip(s)).rejects.toThrow('Prüfsumme')
  s.documents[1].id = 'pdf'
  await expect(auditZip(s)).rejects.toThrow('Doppelte')
  s.documents = []
  await expect(auditZip(s)).rejects.toThrow('fehlt')
  s.entries[0].date = '2025-01-01'
  await expect(auditZip(s)).rejects.toThrow('Geschäftsjahr')
})
it('trennt ausgestellte Rechnungskopien von Belegoriginalen und weist Teilzahlungen aus', async () => {
  const s = sample()
  s.profile = 'capital'
  const address = { street: 'Kai 2', zip: '12345', city: 'Hamburg' }
  s.invoices.push({
    id: 'r',
    customer: 'Nord',
    number: 'RE-1',
    description: 'Reparatur',
    direction: 'out',
    cents: 11900,
    due: '2026-01-31',
    instalments: ['z'],
  })
  s.entries.push({ ...entry, id: 'z', debit: '1800', credit: '4000', document: undefined })
  s.letters.push({
    invoice: 'r',
    rate: 19,
    date: '2026-01-02',
    service: '2026-01-01',
    company: s.company,
    recipient: 'Nord',
    number: 'RE-1',
    address,
    stationery: {
      address,
      email: 'team@example.org',
      phone: '',
      tax: '123',
      iban: 'DE89370400440532013000',
      accent: '#00695c',
      footer: 'Muster',
    },
  })
  const fonts = ['Regular', 'Bold'].map((n) =>
    readFileSync('apps/web/fonts/LiberationSans-' + n + '.ttf')
  )
  const files = unzipSync(await auditZip(s, new Set(), fonts))
  expect(strFromU8(files['Rechnungskopien/000001.pdf'].slice(0, 5))).toBe('%PDF-')
  expect(strFromU8(files['Rechnungen.csv'])).toContain('75,20;"Rechnungskopien/000001.pdf"')
  expect(strFromU8(files['Positionen.csv'])).toContain('100,00;19')
  expect(strFromU8(files['Zahlungen.csv'])).toContain('"r";"z";43,80')
  expect(files['EUER.csv']).toBeUndefined()
})

it('übernimmt Belegverweise aus den Jahresakten und zeigt Archivbelege in den Jahresakten', async () => {
  const { fileView } = await import('../packages/accounting/year-files.ts')
  const s = empty('Test GmbH', 2026)
  s.documents.push(doc)
  s.entries.push(entry)
  const closing = fileView(s).abschluesse[0]
  const [booked] = closing.buchungen as Record<string, unknown>[]
  expect(booked.beleg).toMatchObject({ name: doc.name, sha256: doc.hash })
  const invoice = { ...booked, id: 'B-ER-1', beleg: undefined, eRechnungHash: doc.hash }
  const added = { ...booked, id: 'B-12', beleg: { name: 'Beleg.pdf', sha256: doc.hash.toUpperCase() } }
  const n = change(
    s,
    {
      type: 'yearFile',
      mandant: 'standard',
      op: 'save',
      closing: { ...closing, buchungen: [booked, added, invoice] },
    },
    owner
  )
  expect(auditSelection(n).rows[1]).toMatchObject({ document: doc.id, hash: doc.hash })
  expect(auditSelection(n).rows[2]).toMatchObject({ document: doc.id, hash: doc.hash })
  expect(auditSelection(n).documents).toHaveLength(1)
  const files = unzipSync(await auditZip(n))
  expect(strFromU8(files['Journal.csv'])).toContain('B-12')
  expect(sha(files['Belege/000001.pdf'])).toBe(doc.hash)
})
