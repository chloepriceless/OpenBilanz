import { it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { empty, schema } from '../packages/core/schema.ts'
import { change } from '../packages/core/index.ts'
import { planning, projection } from '../packages/reporting/plan.ts'
import { linesFor } from '../packages/invoices/issue.ts'
import { sqlite, database } from '../packages/database/server.ts'
import { createServer } from '../apps/server/server.ts'
import { managed, modifyTeam } from '../apps/server/team.ts'

const owner = { tenant: 'alpha', name: 'Leitung', role: 'owner' } as const
const address = { street: 'Kai 2', zip: '12345', city: 'Hamburg' }
const contact = {
  name: 'Nordlicht',
  address,
  email: 'office@example.org',
  phone: '',
  kind: 'Kunde',
  notes: 'intern',
} as const
const paper = {
  address,
  email: 'team@example.org',
  phone: '',
  tax: '123',
  iban: 'DE89370400440532013000',
  accent: '#00695c',
  footer: 'Muster',
}
const client = change(empty('Test GmbH', 2026), { type: 'contact', payload: contact }, owner)
const contactId = client.contacts[0].id
const invoice = {
  customer: contact.name,
  contactId,
  direction: 'out',
  description: 'Beratung',
  cents: 11900,
  due: '2026-01-30',
} as const
const draft = change(client, { type: 'invoice', payload: invoice }, owner)
const approved = change(draft, { type: 'approve', id: draft.drafts[0].id }, owner)
const ready = change(approved, { type: 'stationery', payload: paper }, owner)
const issue = {
  type: 'issue',
  id: approved.invoices[0].id,
  number: 'RE-1',
  date: '2026-01-03',
  service: '2026-01-01',
  address,
  rate: 19,
} as const
it('Kontakte bleiben im Archiv verknüpft und können keine neuen Posten erhalten', () => {
  const archived = change(approved, { type: 'archiveContact', id: contactId, archived: true }, owner)
  expect(schema.parse(archived).invoices[0].contactId).toBe(contactId)
  expect(() => change(archived, { type: 'invoice', payload: invoice }, owner)).toThrow(/Kontakt/)
  expect(() =>
    change(client, { type: 'invoice', payload: { ...invoice, direction: 'in' } }, owner)
  ).toThrow(/Kontakt/)
  expect(() => change(client, { type: 'contact', payload: contact }, owner)).toThrow(/vergeben/)
  expect(() =>
    change(client, { type: 'contact', payload: contact }, { ...owner, role: 'draft' })
  ).toThrow(/Berechtigung/)
})
it('Ausstellung fixiert Briefpapier und Anschriften, berücksichtigt Centbeträge und schützt Nummern', () => {
  expect(() => change(approved, issue, owner)).toThrow(/Briefpapier/)
  expect(() => change(ready, issue, { ...owner, role: 'draft' })).toThrow(/Berechtigung/)
  expect(() => change(ready, { ...issue, date: '2026-02-01' }, owner)).toThrow(/Datum/i)
  expect(() => linesFor({ ...ready.invoices[0], cents: 3 }, 19)).toThrow(/centgenau/)
  const issued = change(ready, issue, owner)
  const changed = change(
    change(issued, { type: 'stationery', payload: { ...paper, tax: '456' } }, owner),
    { type: 'contact', id: contactId, payload: { ...contact, name: 'Neuer Name' } },
    owner
  )
  expect(schema.parse(changed).letters[0]).toMatchObject({
    number: 'RE-1',
    recipient: 'Nordlicht',
    stationery: paper,
  })
  expect(ready.entries).toEqual([])
  expect(issued.entries).toMatchObject([
    { invoice: issue.id, debit: '1200', credit: '4400', cents: 10000, date: issue.date },
    { invoice: issue.id, debit: '1200', credit: '3806', cents: 1900, date: issue.date },
  ])
  expect(changed.entries).toEqual(issued.entries)
  expect(() => change(changed, issue, owner)).toThrow()
  expect(() =>
    change(
      changed,
      { type: 'invoice', payload: { ...invoice, contactId: undefined, number: 're-1' } },
      owner
    )
  ).toThrow(/vergeben/)
  expect(() =>
    schema.parse({ ...issued, letters: [{ ...issued.letters[0], number: 'RE-2' }] })
  ).toThrow()
})
it('Szenarien simulieren Verzug, Quote, Einmalzahlung und Reserve ohne Buchung', () => {
  const original = {
    name: 'Basis',
    income: 0,
    expense: 0,
    delay: 0,
    percent: 100,
    once: 0,
    offset: 0,
    reserve: 0,
  }
  const start = '2026-01-01'
  expect(projection(ready, start, original).map((x) => x.balance)).toEqual(
    planning(ready, start).map((x) => x.balance)
  )
  const s = change(
    ready,
    {
      type: 'scenario',
      payload: { ...original, delay: 1, percent: 50, once: 4000, expense: 50, reserve: 2000 },
    },
    owner
  )
  const [first, second] = projection(s, start, s.scenarios[0])
  expect(first).toMatchObject({ balance: -4050, headroom: -6050, received: 0, base: 11900 })
  expect(second).toMatchObject({ balance: 1850, headroom: -150, received: 5950 })
  expect(s.entries).toEqual(ready.entries)
  expect(change(s, { type: 'removeScenario', id: s.scenarios[0].id }, owner).scenarios).toEqual([])
})
it('Web- und MCP-Zugänge bleiben kanal- und firmengebunden. Ein Widerruf wirkt sofort.', async () => {
  const db = sqlite(':memory:')
  await db.save('alpha', null, ready)
  await db.save('beta', null, client)
  const admin = 'a'.repeat(48)
  const app = await createServer(
    db,
    [{ ...owner, token: admin, workspaces: [{ tenant: 'beta', role: 'owner' }] }],
    false
  )
  const get = (token: string, path = '/api/team', tenant = 'alpha') =>
    app.inject({
      method: 'GET',
      url: path,
      headers: { authorization: 'Bearer ' + token, 'x-openbilanz-tenant': tenant },
    })
  const post = (payload: object, token = admin, tenant = 'alpha') =>
    app.inject({
      method: 'POST',
      url: '/api/team',
      headers: { authorization: 'Bearer ' + token, 'x-openbilanz-tenant': tenant },
      payload,
    })
  try {
    const create = {
      type: 'create',
      name: 'Assistenz',
      tenant: 'alpha',
      channel: 'Web',
      role: 'read',
    } as const
    expect((await post({ ...create, tenant: 'beta' })).statusCode).toBe(403)
    expect((await post({ ...create, role: 'owner' })).statusCode).toBeGreaterThanOrEqual(400)
    expect((await post({ ...create, expires: '2000-01-01' })).statusCode).toBeGreaterThanOrEqual(400)
    const { token } = (await post(create)).json()
    expect(token).toMatch(/^ob3_/)
    expect((await get(token)).statusCode).toBe(403)
    expect((await post(create, token)).statusCode).toBe(403)
    expect((await get(token, '/api/state', 'beta')).statusCode).toBe(403)
    expect((await get(token, '/api/state')).json().actor.role).toBe('read')
    const list = await get(admin)
    expect(list.body).not.toContain(token)
    expect(list.body).not.toContain(admin)
    expect(list.body).not.toContain('digest')
    expect(JSON.stringify(await db.read('alpha'))).not.toContain('Assistenz')
    const id = list.json().members[0].id
    expect(
      (await post({ type: 'role', tenant: 'beta', id, role: 'approve' }, admin, 'beta')).statusCode
    ).toBeGreaterThanOrEqual(400)
    const [prior] = await db.directory.list('alpha')
    await post({ type: 'role', tenant: 'alpha', id, role: 'approve' })
    expect(await db.directory.edit(prior, { role: 'draft' }, 'wrong-state')).toBe(false)
    expect((await get(token, '/api/state')).json().actor.role).toBe('approve')
    expect(await managed(db.directory, token, true)).toEqual([])
    await post({ type: 'revoke', tenant: 'alpha', id })
    expect((await get(token, '/api/state')).statusCode).toBe(401)
    const access = (await get(admin)).json()
    const actor = list.json().configured[0].accessId
    expect(actor).toMatch(/^config-/)
    expect(access.history).toMatchObject([
      { member: id, step: 1, actor, previous: null, role: 'read' },
      { member: id, step: 2, actor, previous: 'read', role: 'approve' },
      { member: id, step: 3, actor, previous: 'approve', role: null },
    ])
    expect(access.history[2].at).toBe(access.members[0].revoked)
    expect(JSON.stringify(access)).not.toContain(token)
    expect((await get(admin, '/api/team', 'beta')).json().history).toHaveLength(0)
    expect(
      (await post({ ...create, channel: 'MCP', role: 'approve' })).statusCode
    ).toBeGreaterThanOrEqual(400)
    await expect(modifyTeam(db.directory, { ...create, channel: 'MCP' }, true)).rejects.toThrow()
    const mcp = (await post({ ...create, channel: 'MCP' })).json().token
    expect((await get(mcp, '/api/state')).statusCode).toBe(401)
    expect(await managed(db.directory, mcp, true)).toMatchObject([{ tenant: 'alpha', role: 'read' }])
  } finally {
    await app.close()
    await db.close()
  }
})
it.skipIf(!process.env.DATABASE_URL)(
  'PostgreSQL speichert getrennte, widerrufbare Zugänge',
  async () => {
    const db = await database()
    try {
      const tenant = randomUUID()
      const { token } = await modifyTeam(
        db.directory,
        { type: 'create', tenant, name: 'Agent', channel: 'MCP', role: 'draft' },
        false
      )
      const [m] = await db.directory.list(tenant)
      expect(await managed(db.directory, token!, true)).toMatchObject([{ role: 'draft', tenant }])
      await modifyTeam(
        db.directory,
        { type: 'role', tenant, id: m.id, role: 'read' },
        false,
        'Zugangskennung'
      )
      expect(await db.directory.edit(m, { role: 'read' })).toBe(false)
      await modifyTeam(db.directory, { type: 'revoke', tenant, id: m.id }, false, 'Zugangskennung')
      expect(await managed(db.directory, token!, true)).toEqual([])
      expect((await db.directory.snapshot(tenant)).history).toMatchObject([
        { member: m.id, step: 1, previous: null, role: 'draft' },
        { member: m.id, step: 2, actor: 'Zugangskennung', previous: 'draft', role: 'read' },
        { member: m.id, step: 3, actor: 'Zugangskennung', previous: 'read', role: null },
      ])
    } finally {
      await db.close()
    }
  }
)

it('sichert den Zugangsverlauf über Neustarts und rollt eine Rolle bei fehlendem Nachweis zurück', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const { DatabaseSync } = await import('node:sqlite')
  const { teamDDL } = await import('../packages/database/team.ts')
  const folder = mkdtempSync(join(tmpdir(), 'ob3-zugriff-'))
  const file = join(folder, 'test.sqlite')
  // Existing installation before the access journal was introduced.
  const previous = new DatabaseSync(file)
  previous.exec(teamDDL)
  previous
    .prepare(
      'INSERT INTO ob_members (id,tenant,name,role,channel,digest,created) VALUES(?,?,?,?,?,?,?)'
    )
    .run('member', 'alpha', 'Test', 'read', 'Web', 'testdigest', '2024-01-03T00:00:00.000Z')
  previous.close()
  let store = sqlite(file)
  try {
    expect((await store.directory.snapshot('alpha')).history).toEqual([])
    const [old] = await store.directory.list('alpha')
    expect(await store.directory.edit(old, { role: 'draft' }, 'owner-a')).toBe(true)
    await store.close()
    store = sqlite(file)
    const [member] = await store.directory.list('alpha')
    expect(member.role).toBe('draft')
    expect((await store.directory.snapshot('alpha')).history).toMatchObject([
      { member: 'member', step: 1, previous: 'read', role: 'draft', actor: 'owner-a' },
    ])
    const blocker = new DatabaseSync(file)
    blocker.exec(
      "CREATE TRIGGER reject_test BEFORE INSERT ON ob_member_events BEGIN SELECT RAISE(ABORT, 'Nachweis nicht gespeichert'); END"
    )
    blocker.close()
    await expect(store.directory.edit(member, { role: 'approve' }, 'owner-b')).rejects.toThrow(
      'Nachweis nicht gespeichert'
    )
    expect((await store.directory.list('alpha'))[0].role).toBe('draft')
    expect((await store.directory.snapshot('alpha')).history).toHaveLength(1)
    await expect(
      modifyTeam(
        store.directory,
        { type: 'create', name: 'Test 2', tenant: 'alpha', role: 'read', channel: 'Web' },
        false,
        'owner-b'
      )
    ).rejects.toThrow('Nachweis nicht gespeichert')
    expect(await store.directory.list('alpha')).toHaveLength(1)
  } finally {
    await store.close()
    rmSync(folder, { recursive: true, force: true })
  }
})
