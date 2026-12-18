import { unzipSync, strFromU8 } from 'fflate'
import { auditZip } from '../packages/reporting/audit.ts'
import { auditSelection } from '../packages/reporting/audit-selection.ts'
import { it, expect, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { Storage, organization } from '../apps/hosting/storage.ts'
import { Access } from '../apps/hosting/access.ts'
import { hosting } from '../apps/hosting/server.ts'
import { tenant } from '../apps/hosting/routes.ts'
import { intake, encryptReceipt, uploadToken } from '../packages/vault/intake.ts'
import { snapshot, pointer, randomKey } from '../packages/vault/crypto.ts'
import type { Call } from '../packages/vault/types.ts'
import { empty, schema, invoiceXML } from '../packages/core/schema.ts'
import { change } from '../packages/core/index.ts'
import { readMail, receiptFile } from '../packages/documents/incoming.ts'
import {
  collectPaperless,
  collectMail,
  oauthAccess,
  settings,
  mailbox,
  paperless,
  type Progress,
} from '../apps/intake/sources.ts'
import { xmlBill, eml } from './intake-fixture.ts'

const imap = vi.hoisted(() => ({
  connect: vi.fn(),
  close: vi.fn(),
  on: vi.fn(),
  mailboxOpen: vi.fn(),
  search: vi.fn(),
  fetchOne: vi.fn(),
}))
vi.mock('imapflow', () => ({
  ImapFlow: class {
    constructor() {
      return imap
    }
  },
}))
const doc = receiptFile(Buffer.from(xmlBill), 'rechnung.xml', { via: 'IMAP' })!
const mail = mailbox.parse({
  type: 'imap',
  host: 'imap.example.org',
  user: 'invoices',
  passwordEnv: 'OB_PASS',
  since: '2026-01-01',
  senders: ['bill@example.org'],
  archive: true,
})
function progress() {
  const values = new Map<string, string>()
  return {
    get: (k: string) => values.get(k),
    put: (k: string, v: string) => values.set(k, v),
    accept: vi.fn(async () => {}),
    skip: vi.fn(),
    archive: vi.fn(async () => {}),
  } satisfies Progress
}
it('erfindet für namenlose Anhänge keinen Originalnamen', async () => {
  const anonymous = Buffer.from(eml.toString().replace('; filename="rechnung.xml"', ''))
  const mail = await readMail(anonymous, 'EML')
  expect(mail.documents).toHaveLength(1)
  expect(mail.documents[0].name).toBe('Beleg.xml')
  expect(mail.documents[0].source?.filename).toBeUndefined()
  const named = await readMail(eml, 'IMAP')
  expect(named.documents[0].source?.filename).toBe('rechnung.xml')
})
it('liest IMAP mit UID-Grenzen, ohne Schreibzugriff und ohne Fortschritt bei Fehlern', async () => {
  const state = progress()
  imap.mailboxOpen.mockResolvedValue({ uidValidity: 11n, uidNext: 45, exists: 44 })
  imap.search.mockResolvedValue([7, 13, 44])
  imap.fetchOne.mockResolvedValue({ size: eml.length, source: eml })
  state.accept.mockRejectedValueOnce(Error('Abruf unterbrochen'))
  await expect(collectMail(mail, state, { OB_PASS: 'test' })).rejects.toThrow()
  await collectMail(mail, state, { OB_PASS: 'test' })
  expect(imap.mailboxOpen).toHaveBeenCalledWith('INBOX', { readOnly: true })
  expect(imap.search.mock.calls[1][0].uid).toBe('1:44')
  expect(state.accept).toHaveBeenCalledTimes(4)
  expect(state.archive).toHaveBeenCalledWith(eml)
  await collectMail(mail, state, { OB_PASS: 'test' })
  expect(state.accept).toHaveBeenCalledTimes(4)
  expect(imap.close).toHaveBeenCalledTimes(3)
  expect((await readMail(eml, 'IMAP', ['abc@example.org'])).documents).toEqual([])
})
it('überspringt IMAP-Mails mit abweichender Größe, protokolliert sie und quittiert die UID', async () => {
  const state = progress()
  imap.fetchOne.mockReset()
  imap.mailboxOpen.mockResolvedValue({ uidValidity: 12n, uidNext: 10, exists: 3 })
  imap.search.mockResolvedValue([3, 5, 9])
  imap.fetchOne.mockImplementation(async (uid: string, query: { size?: boolean }) =>
    uid === '3'
      ? { size: eml.length + 7, source: eml }
      : uid === '5' && query.size
        ? { size: 0 }
        : { size: eml.length, source: eml }
  )
  await collectMail(mail, state, { OB_PASS: 'test' })
  expect(state.skip).toHaveBeenCalledWith(expect.stringContaining('Größe weicht'))
  expect(state.skip).toHaveBeenCalledWith(expect.stringContaining('ohne Größenangabe'))
  expect(state.accept).toHaveBeenCalledTimes(1)
  imap.search.mockClear()
  await collectMail(mail, state, { OB_PASS: 'test' })
  expect(imap.search).not.toHaveBeenCalled()
  expect(state.accept).toHaveBeenCalledTimes(1)
  imap.fetchOne.mockReset()
  imap.fetchOne.mockResolvedValue({ size: eml.length, source: eml })
})
it('verwendet OAuth nur am passenden Anbieter und merkt sich die Rotation', async () => {
  const o = { provider: 'google', clientId: 'client', refreshEnv: 'OB_REFRESH' }
  const raw = { ...mail, passwordEnv: undefined, oauth: o }
  expect(mailbox.safeParse(raw).success).toBe(false)
  const m = mailbox.parse({ ...raw, host: 'imap.gmail.com' })
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({ access_token: 'access', refresh_token: 'renewed' })
  )
  const state = progress()
  for (let n = 0; n < 2; n++)
    expect(await oauthAccess(m, { OB_REFRESH: 'first' }, state, request)).toBe('access')
  expect(String(request.mock.calls[1][1]?.body)).toContain('refresh_token=renewed')
})
it('läuft ohne Paperless und liest nur markierte Originale mit OCR ohne fremden Folgelink', async () => {
  const p = paperless.parse({
    type: 'paperless',
    url: 'https://example.org/archiv/',
    tokenEnv: 'OB_TOKEN',
    tag: 17,
    since: '2026-01-01',
  })
  expect(settings.parse({ sources: [mail] }).minutes).toBe(15)
  expect(settings.parse({ sources: [p, mail] }).sources).toHaveLength(2)
  expect(paperless.safeParse({ ...p, url: 'http://example.org' }).success).toBe(false)
  const row = {
    id: 1,
    tags: [17],
    title: 'Lieferung',
    modified: 't1',
    original_file_name: 'Lieferung.pdf',
    content: 'Rechnung Nr. OB-8888',
  }
  const request = vi.fn<typeof fetch>(async (url) =>
    String(url).includes('download')
      ? new Response('%PDF-1.6 test')
      : String(url).endsWith('/1/')
        ? Response.json(row)
        : Response.json({ next: 'https://example.net/', results: [row] })
  )
  const state = progress()
  for (let n = 0; n < 2; n++)
    await collectPaperless(p, state, { OB_TOKEN: 'test-token' }, false, request)
  expect(state.accept).toHaveBeenCalledWith(
    expect.objectContaining({ text: row.content, source: expect.objectContaining({ paperlessId: 1 }) })
  )
  expect(request.mock.calls[0][0]).toContain('tags__id__all=17')
  expect(request.mock.calls[0][1]?.redirect).toBe('error')
  expect(request.mock.calls[1][0]).toBe(
    'https://example.org/archiv/api/documents/1/download/?original=true'
  )
  expect(String(request.mock.calls[3][0])).toContain('page=2')
  expect(request).toHaveBeenCalledTimes(4)
  const withoutName = progress()
  const unnamed = { ...row, original_file_name: null }
  await collectPaperless(p, withoutName, { OB_TOKEN: 'test' }, false, async (url) =>
    String(url).includes('download')
      ? new Response('%PDF-1.6 test')
      : Response.json(String(url).endsWith('/1/') ? unnamed : { next: null, results: [unnamed] })
  )
  expect(withoutName.accept).toHaveBeenCalledWith(
    expect.objectContaining({
      name: 'Lieferung.pdf',
      source: { via: 'Paperless-ngx', paperlessId: 1, subject: row.title },
    })
  )
  const moved = progress()
  const changed: typeof fetch = async (url) =>
    String(url).endsWith('/1/') ? Response.json({ ...row, tags: [18] }) : request(url)
  await expect(collectPaperless(p, moved, { OB_TOKEN: 'test' }, false, changed)).rejects.toThrow()
  expect(moved.accept).not.toHaveBeenCalled()
  row.tags = [18]
  await expect(collectPaperless(p, state, { OB_TOKEN: 'test' }, false, request)).rejects.toThrow()
})
it('prüft XML, archiviert das Original und verknüpft höchstens eine Verbindlichkeit', async () => {
  expect(invoiceXML(Buffer.from('<!DOCTYPE doc><Invoice/>'))).toBe(false)
  const actor = { role: 'owner', tenant: 'abc', name: 'A' } as const
  const s = change(empty('abc', 2026), { type: 'document', payload: doc }, actor)
  const a = {
    type: 'invoice',
    payload: {
      direction: 'in',
      receipt: s.documents[0].id,
      number: '123',
      description: 'Rechnung',
      customer: 'L',
      due: '2026-04-01',
      cents: 10000,
    },
  } as const
  const pending = schema.parse(change(s, a, actor))
  expect(pending.entries.length).toBe(0)
  expect(auditSelection(pending).documents).toHaveLength(0)
  const approved = change(pending, { type: 'approve', id: pending.drafts[0].id }, actor)
  expect(auditSelection(approved).documents).toEqual(s.documents)
  const files = unzipSync(await auditZip(approved))
  expect(strFromU8(files['Belege/000001.xml'])).toBe(xmlBill)
  expect(strFromU8(files['Rechnungen.csv'])).toContain(s.documents[0].id)
  expect(() => change(pending, { ...a, payload: { ...a.payload, number: '124' } }, actor)).toThrow()
  expect(() => change(s, { ...a, payload: { ...a.payload, direction: 'out' } }, actor)).toThrow()
})
it('koppelt nur den Inhaber, isoliert Arbeitsbereiche und akzeptiert verschlüsselte Zustellungen genau einmal bis zur Entnahme', async () => {
  const db = new Storage(':memory:', randomBytes(32))
  const domain = 'alpha.kunden.example'
  const plan = { status: 'active', paidThrough: '', cents: 0 } as const
  const org = organization(domain, plan).org
  const principal = { owner: true, key: randomKey(), uid: org.users[0].uid, org: domain }
  const access = new Access(db, 'portal.example')
  const file = await snapshot(principal, empty('Test', 2026))
  org.files.push(await pointer(file, []))
  org.network = { rules: ['192.0.2.11'], revision: 1 }
  db.save(org)
  db.put(domain, file)
  const other = organization('beta.kunden.example', plan).org
  other.network = org.network
  db.save(other)
  const app = await hosting({
    db,
    host: 'kunden.example',
    edge: { portal: 'portal.example', adminIP: '192.0.2.1', proxyIP: '127.0.0.1' },
  })
  try {
    const call: Call = async <T>(op: string, args: Record<string, unknown> = {}) =>
      db.atomic(() => tenant(db, access, db.get(domain)!, org.users[0], op, args) as T)
    const service = intake(principal, file.box, call)
    const config = await service.setup()
    const token = await uploadToken(config)
    const packet = await encryptReceipt(config, doc)
    expect(JSON.stringify(packet)).not.toContain(doc.name)
    expect(JSON.stringify(db.get(domain))).not.toContain(config.secret)
    const post = (op: string, host = domain, auth = token) =>
      app.inject({
        method: 'POST',
        url: '/_vault',
        headers: {
          host,
          origin: 'https://' + host,
          'x-openbilanz-ip': '192.0.2.11',
          authorization: 'Bearer ' + auth,
        },
        payload: { op, args: packet },
      })
    expect(
      (await post('checkDelivery', domain, await uploadToken({ ...config, recipient: randomKey() })))
        .statusCode
    ).toBe(403)
    expect((await post('index')).statusCode).toBe(401)
    expect((await post('deliver', other.domain)).statusCode).toBe(403)
    expect((await post('deliver', domain, randomKey())).statusCode).toBe(403)
    expect(() =>
      tenant(db, access, db.get(domain)!, { ...org.users[0], owner: false }, 'inboxList', {
        box: file.box,
      })
    ).toThrow()
    for (let n = 0; n < 2; n++) expect((await post('deliver')).statusCode).toBe(200)
    expect((await service.list()).items.length).toBe(1)
    db.verify()
    expect(await service.read(config.channel, packet.id)).toEqual(doc)
    const fake: Call = async <T>() =>
      ({ ...packet, data: (packet.data[0] === 'A' ? 'B' : 'A') + packet.data.slice(1) }) as T
    await expect(intake(principal, file.box, fake).read(config.channel, packet.id)).rejects.toThrow()
    await expect(
      intake(principal, crypto.randomUUID(), call).read(config.channel, packet.id)
    ).rejects.toThrow()
    await service.stop(config.channel)
    expect((await post('deliver')).statusCode).toBe(403)
    expect(await service.read(config.channel, packet.id)).toEqual(doc)
    await service.remove(config.channel, packet.id)
    expect((await service.list()).items).toEqual([])
    expect(db.inboxBytes(domain)).toBe(0)
  } finally {
    await app.close()
    db.close()
  }
})
