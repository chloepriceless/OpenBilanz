import { it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { unzipSync, strFromU8 } from 'fflate'
import { empty } from '../packages/core/schema.ts'
import { change } from '../packages/core/index.ts'
import { bankSuggestions, suggest } from '../packages/automation/index.ts'
import { advisorZip } from '../packages/reporting/advisor.ts'
import { sqlite } from '../packages/database/server.ts'
import { api } from '../packages/sdk/index.ts'
import { createServer } from '../apps/server/server.ts'
import { grants, users } from '../apps/server/auth.ts'

const receipt = Buffer.from('%PDF-1.6 Nur diese Datei')
const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const entry = {
  id: 'a',
  text: 'Hafenwerk Rechnung 101',
  date: '2025-01-02',
  debit: '6310',
  credit: '1800',
  cents: 10000,
  locked: false,
}
const row = {
  id: 'new',
  text: 'HAFENWERK · Rechnung 103',
  date: '2025-03-02',
  incoming: false,
  cents: 15000,
}
function sample() {
  const s = empty('Nord GmbH', 2025)
  s.entries.push(
    { ...entry, document: 'pdf' },
    { ...entry, id: 'b', date: '2025-02-02', text: 'Hafenwerk Rechnung 102' }
  )
  s.bank.push(row)
  s.documents.push({
    id: 'pdf',
    name: '../privat.pdf',
    hash: hash(receipt),
    mime: 'application/pdf',
    base64: receipt.toString('base64'),
    text: 'OCR geheim',
  })
  return s
}
const owner = { tenant: 'a', name: 'Inhaber', role: 'owner', token: 'a'.repeat(48) } as const
const advisor = {
  tenant: 'a',
  name: 'Extern',
  role: 'advisor' as const,
  token: 'k'.repeat(48),
  advisorPeriods: ['2025-01', '2026-01'],
}
it('nutzt nur eindeutige historische Bankkonten aus derselben Firma und Richtung', () => {
  const s = sample()
  expect(bankSuggestions(s)[0].proposal).toEqual({
    account: '6310',
    history: 2,
    debit: '6310',
    credit: '1800',
  })
  expect(suggest(empty('Andere', 2025), row).history).toBeUndefined()
  expect(suggest(s, { ...row, incoming: true }).history).toBeUndefined()
  expect(suggest(s, { ...row, date: '2025-02-02' }).history).toBeUndefined()
  s.entries.push({ ...entry, id: 'c', debit: '6805' })
  expect(bankSuggestions(s)[0].proposal).toBeUndefined()
  s.entries.pop()
  s.entries.push({ ...entry, id: 'storno', reversalOf: 'a', credit: '6310', debit: '1800' })
  expect(bankSuggestions(s)[0].proposal).toBeUndefined()
})
it('beachtet Regelgrenzen, allgemeine Texte, Banktexte und schon vorhandene Kandidaten', () => {
  const s = sample()
  s.rules.push({ id: 'r', contains: 'Hafenwerk', account: '6805', maxCents: 10000 })
  expect(bankSuggestions(s)[0].proposal).toBeUndefined()
  expect(suggest(s, { ...row, cents: 9999 })).toMatchObject({ account: '6805', rule: 'Hafenwerk' })
  s.rules = []
  s.entries[1].date = entry.date
  expect(suggest(s, row).history).toBeUndefined()
  s.entries[1].date = '2025-02-02'
  for (const e of s.entries) e.text = 'SEPA Lastschrift 123'
  expect(suggest(s, { ...row, text: 'SEPA Lastschrift 456' }).history).toBeUndefined()
  s.bank.push(
    ...s.entries.map((e) => ({ ...row, id: 'row' + e.id, date: e.date, entry: e.id, cents: e.cents }))
  )
  expect(suggest(s, row).history).toBe(2)
  s.entries.push({ ...entry, id: 'match', cents: row.cents, date: row.date })
  expect(bankSuggestions(s)[0].proposal).toBeUndefined()
})
it('begrenzt Übergaben auf den Zeitraum und prüft Dateien, Belege und Festschreibungen', async () => {
  const sampleState = sample()
  sampleState.entries[0].text = '=Test'
  const s = change(sampleState, { type: 'finalizeMonth', month: 1, confirm: true }, owner)
  const files = unzipSync(
    await advisorZip(s, 1, { attachments: true, datev: { advisor: '1234', client: '5' } })
  )
  const manifest = JSON.parse(strFromU8(files['Manifest.json']))
  expect(manifest.entries).toBe(1)
  for (const name of Object.keys(files).filter((f) => f !== 'Manifest.json'))
    expect(manifest.sha256[name]).toBe(hash(files[name]))
  expect(hash(files['Nachweise/2025-01.json'])).toBe(s.seals[0].hash)
  expect(strFromU8(files['Belege/1.pdf'])).toEqual(receipt.toString())
  expect(strFromU8(files['Journal.csv'])).toContain("'=Test")
  expect(strFromU8(files['EXTF_2025-01.csv'])).toContain('1234;5;20250101')
  expect(
    Object.values(files)
      .map((b) => strFromU8(b))
      .join('')
  ).not.toMatch(/Rechnung 102|privat.pdf|OCR geheim/)
  expect(
    Object.keys(unzipSync(await advisorZip(s, 0, { datev: { advisor: '1', client: '5' } }))).filter(
      (f) => f.startsWith('EXTF')
    )
  ).toHaveLength(2)
  s.documents[0].hash = '0'.repeat(64)
  await expect(advisorZip(s, 1, { attachments: true })).rejects.toThrow('Prüfsumme')
  await expect(advisorZip(s, 13)).rejects.toThrow()
})
it('trennt REST-Rollen je Firma, MCP und die Monatsfreigabe der Kanzlei', async () => {
  const db = sqlite(':memory:')
  await db.save('a', null, sample())
  await db.save('b', null, empty('Süd GmbH', 2025))
  await db.save('c', null, empty('West GmbH', 2025))
  const config = users.parse([{ ...owner, workspaces: [{ tenant: 'b', role: 'read' }] }, advisor])
  expect(grants(owner.token, config, true)).toEqual([])
  const app = await createServer(db, config, false)
  try {
    const url = await app.listen({ host: '127.0.0.1', port: 0 })
    const client = api(owner.token, url + '/api')
    const permissions = await client.team()
    expect(permissions.configured.find((x) => x.role === 'advisor')).toMatchObject({
      advisorPeriods: advisor.advisorPeriods,
      accessId: expect.stringMatching(/^config-/),
    })
    expect(JSON.stringify(permissions)).not.toContain(advisor.token)
    const list = await client.list()
    expect(list.map((x) => x.company)).toEqual(['Nord GmbH', 'Süd GmbH'])
    expect(list.map((x) => x.accessId)).toEqual(grants(owner.token, config).map((a) => a.accessId))
    expect(list[0].accessId).not.toBe(list[1].accessId)
    expect(JSON.stringify(list)).not.toMatch(/Hafenwerk|token|documents|OCR/)
    expect((await client.select('b').load()).actor.role).toBe('read')
    const action = {
      type: 'rule' as const,
      payload: { contains: 'ABC', maxCents: 100, account: '6310' },
    }
    await expect(client.select('b').submit(0, action)).rejects.toThrow('Keine Berechtigung')
    await expect(client.select('c').load()).rejects.toThrow('verweigert')
    await expect(client.select('c').submit(0, action)).rejects.toThrow('verweigert')
    const ownerHeaders = { authorization: 'Bearer ' + owner.token }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/actions',
          headers: ownerHeaders,
          payload: { revision: 0, action, tenant: 'b' },
        })
      ).statusCode
    ).toBe(409)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/mcp',
          headers: { ...ownerHeaders, 'x-openbilanz-tenant': 'b' },
        })
      ).statusCode
    ).toBe(401)
    await client.submit(0, action)
    expect((await db.read('a'))?.drafts).toHaveLength(1)
    expect((await db.read('b'))?.drafts).toHaveLength(0)
    const headers = { authorization: 'Bearer ' + advisor.token }
    for (const path of [
      '/api/workspaces',
      '/api/state',
      '/api/actions',
      '/mcp',
      '/api/advisor/2025-02',
      '/api/advisor/2026-01',
    ]) {
      const r = await app.inject({
        url: path,
        headers,
        method: ['/mcp', '/api/actions'].includes(path) ? 'POST' : 'GET',
      })
      expect([401, 403, 404], path).toContain(r.statusCode)
    }
    const request = '/api/advisor/2025-01'
    expect(
      (await app.inject({ url: request, headers: { ...headers, 'x-openbilanz-tenant': 'b' } }))
        .statusCode
    ).toBe(403)
    const res = await app.inject({ url: request + '?attachments=true', headers })
    expect(res.statusCode).toBe(200)
    const files = unzipSync(res.rawPayload)
    expect(Object.keys(files).sort()).toEqual([
      'Belegindex.csv',
      'Journal.csv',
      'Konten.csv',
      'Manifest.json',
    ])
    expect(strFromU8(files['Journal.csv'])).not.toMatch(/Rechnung 102|OCR|ABC/)
  } finally {
    await app.close()
    await db.close()
  }
})
it('lehnt doppelte oder kombinierte Sonderfreigaben beim Start ab', () => {
  for (const bad of [
    { ...owner, workspaces: [{ tenant: 'a', role: 'draft' }] },
    { ...advisor, mcpOnly: true },
    { ...advisor, role: 'owner' },
    { ...advisor, workspaces: [{ tenant: 'b', role: 'read' }] },
    { ...advisor, advisorPeriods: [] },
    { ...advisor, advisorPeriods: undefined },
    { ...advisor, role: 'read' },
  ]) {
    expect(users.safeParse([bad]).success).toBe(false)
  }
})

it('grenzt Lesezugriffe auf den vollständigen freigegebenen Arbeitsbereich ein und protokolliert verschiedene Zugänge trotz Namensgleichheit', async () => {
  const { auditZip } = await import('../packages/reporting/audit.ts')
  const { parse } = await import('csv-parse/sync')
  const db = sqlite(':memory:')
  const initial = change(
    sample(),
    { type: 'yearFile', op: 'create', mandant: 'zweiter', name: 'Andere Akte GmbH' },
    owner
  )
  await db.save('a', null, initial)
  await db.save('b', null, empty('Geheim GmbH', 2025))
  const reader = { ...owner, name: 'Leserin', role: 'read' as const, token: 'l'.repeat(48) }
  const other = { ...owner, token: 'p'.repeat(48), role: 'approve' as const }
  const app = await createServer(db, users.parse([owner, reader, other]), false)
  const headers = (token: string) => ({ authorization: 'Bearer ' + token })
  const get = (url: string, token = reader.token) => app.inject({ url, headers: headers(token) })
  try {
    const response = await get('/api/state')
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.body).toContain('Andere Akte GmbH')
    expect(response.body).not.toContain('Geheim GmbH')
    expect(response.json()).not.toHaveProperty('files')
    const foreign = await app.inject({
      url: '/api/state',
      headers: { ...headers(reader.token), 'x-openbilanz-tenant': 'b' },
    })
    expect(foreign.statusCode).toBe(403)
    expect(foreign.body).not.toContain('Geheim GmbH')
    for (const url of ['/api/team', '/api/navigation-context', '/api/advisor/2025-01', '/mcp'])
      expect([401, 403, 404, 405], url).toContain((await get(url)).statusCode)
    const post = (route: string, payload: Record<string, unknown>, token = reader.token) =>
      app.inject({
        url: '/api/' + route,
        method: 'POST',
        headers: headers(token),
        payload: { tenant: 'a', revision: initial.revision, ...payload },
      })
    for (const action of [
      {
        type: 'booking',
        payload: { date: '2025-01-02', text: 'Fracht', debit: '6815', credit: '1800', cents: 10000 },
      },
      { type: 'reverseEntry', id: 'a', reason: 'Korrektur', date: '2025-01-08' },
      { type: 'finalizeMonth', month: 1, confirm: true },
      { type: 'yearFile', op: 'create', mandant: 'x', name: 'Unzulässig' },
    ])
      expect((await post('actions', { action })).statusCode).toBe(403)
    expect((await post('services', { request: { type: 'status' } })).statusCode).toBe(403)
    const create = await app.inject({
      url: '/api/team',
      method: 'POST',
      headers: headers(reader.token),
      payload: { tenant: 'a', type: 'create', name: 'Unzulässig', role: 'approve', channel: 'Web' },
    })
    expect(create.statusCode).toBe(403)
    expect((await get('/api/team', owner.token)).body).not.toContain('Unzulässig')
    expect(await db.read('a')).toEqual(initial)
    const action = {
      type: 'booking',
      payload: { date: '2025-02-02', text: 'Fracht', debit: '6815', credit: '1800', cents: 10000 },
    }
    expect((await post('actions', { action }, other.token)).statusCode).toBe(200)
    const draft = (await db.read('a'))!
    expect(
      (
        await post(
          'actions',
          { revision: draft.revision, action: { type: 'approve', id: draft.drafts[0].id } },
          owner.token
        )
      ).statusCode
    ).toBe(200)
    const final = (await db.read('a'))!
    const all = (await get('/api/team', owner.token)).json().configured
    const [one, two] = final.log.slice(-2)
    expect(one.by).toBe(two.by)
    expect(one.accessId).toBe(all.find((x: { role: string }) => x.role === 'approve').accessId)
    expect(two.accessId).toBe(all.find((x: { role: string }) => x.role === 'owner').accessId)
    expect(one.accessId).not.toBe(two.accessId)
    const files = unzipSync(await auditZip(final))
    const events = parse(strFromU8(files['Protokoll.csv']), { delimiter: ';', columns: true })
    expect(events.slice(-2)).toMatchObject([
      { Rolle: 'approve', Zugangskennung: one.accessId },
      { Rolle: 'owner', Zugangskennung: two.accessId },
    ])
    const raw = Object.values(files)
      .map((b) => strFromU8(b))
      .join('')
    expect(raw).not.toContain('Andere Akte GmbH')
    for (const user of [owner, other, reader])
      expect(raw + JSON.stringify(final)).not.toContain(user.token)
  } finally {
    await app.close()
    await db.close()
  }
})
