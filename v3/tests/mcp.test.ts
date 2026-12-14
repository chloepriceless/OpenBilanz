import { receiptBytes } from './receipt.ts'
import { it, expect } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createServer } from '../apps/server/server.ts'
import { demo } from '../packages/core/demo.ts'
import { sqlite } from '../packages/database/server.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const token = 'a'.repeat(48),
  reader = 'b'.repeat(48)
const headers = { authorization: 'Bearer ' + token }
const customer = 'Werkstatt'
const invoice = {
  customer,
  direction: 'out',
  cents: 130000,
  due: '2026-11-01',
  description: 'Beratung',
}
it('HTTP MCP → Freigabe nur durch berechtigte Person über REST', async () => {
  const db = sqlite(':memory:')
  const state = demo(2026)
  state.articles.push({
    id: 'lager',
    name: 'Klemme',
    sku: 'K-3',
    kind: 'Artikel',
    text: 'Klemme',
    quantity: 1,
    rate: 19,
    unitCents: 1000,
    purchaseCents: 499,
  })
  const company = {
    id: 'kontor',
    name: 'Kontor',
    kind: 'Kunde' as const,
    email: 'private@example.org',
    phone: '123',
    notes: 'intern',
  }
  state.quotes.push({
    id: 'angebot',
    customer: 'Kontor',
    number: 'AN-1',
    description: 'Vertraulich',
    address: { street: 'Privatweg', zip: '12345', city: 'Kiel' },
    date: '2026-02-20',
    validUntil: '2026-03-26',
    lines: [{ text: 'Leistung', quantity: 1, rate: 19, unitCents: 10000 }],
    costs: [1234],
    history: [{ status: 'Versendet', date: '2026-02-20', note: 'Geheim' }],
  })
  state.jobs.push({
    id: 'job',
    number: 'AU-1',
    title: 'Montage',
    customer: 'Kontor',
    contactId: 'kontor',
    start: '2026-03-10',
    notes: 'INTERNER TEXT',
    status: 'Geplant',
    rate: 19,
    items: [],
    bills: [],
  })
  state.contacts.push(company, { ...company, id: 'alt', name: 'Archiv', archived: true })
  state.scenarios.push({
    id: 'winter',
    name: 'Winterplanung',
    income: 0,
    expense: 0,
    delay: 0,
    percent: 100,
    once: 0,
    offset: 0,
    reserve: 100,
  })
  state.documents.push({
    id: 'doc',
    name: 'Rechnung.pdf',
    mime: 'application/pdf',
    ...receiptBytes('a'),
    text: 'VERTRAULICHE NOTIZ\nRechnungsnummer HK-4435\nGesamtbetrag 33,33 EUR\nDatum 28.01.2026',
  })
  state.bank.push({
    id: 'transfer',
    date: '2026-02-13',
    text: 'Hetzner HK-4435',
    cents: 3333,
    incoming: false,
  })
  await db.save('a', null, state)
  const app = await createServer(
    db,
    [
      { token: 'c'.repeat(48), name: 'MCP', role: 'draft', tenant: 'a', mcpOnly: true },
      { token, name: 'Admin', role: 'owner', tenant: 'a' },
      { token: reader, name: 'Leser', role: 'read', tenant: 'a' },
    ],
    false
  )
  const url = await app.listen({ host: '127.0.0.1', port: 0 })
  const client = new Client({ name: 'Tests', version: '1' })
  try {
    expect((await app.inject('/api/state')).statusCode).toBe(401)
    expect(
      (
        await app.inject({
          url: '/api/state',
          headers: { ...headers, origin: 'https://foreign.invalid' },
        })
      ).statusCode
    ).toBe(403)
    expect((await app.inject('/openapi.json')).statusCode).toBe(200)
    await client.connect(
      new StreamableHTTPClientTransport(new URL(url + '/mcp'), {
        requestInit: { headers: { authorization: 'Bearer ' + 'c'.repeat(48) } },
      })
    )
    const names = (await client.listTools()).tools.map((t) => t.name)
    expect(names).toHaveLength(30)
    expect(names).toEqual(
      expect.arrayContaining([
        'get_tasks',
        'list_recurring',
        'suggest_documents',
        'list_quotes',
        'list_jobs',
        'list_articles',
        'list_invoice_series',
        'list_partner_balances',
        'list_contacts',
        'list_scenarios',
        'list_assets',
        'get_annual_review',
        'suggest_bank_matches',
      ])
    )
    const query = async (name: string) => {
      const result = await client.callTool({ name, arguments: {} })
      return JSON.parse((result.content as { text: string }[])[0].text)
    }
    expect((await query('get_dashboard')).indicators).toMatchObject({
      backlog: expect.any(Number),
      travelCost: 0,
      provisionalIncome: { net: expect.any(Number) },
    })
    const [article] = await query('list_articles')
    expect(article.stock).toMatchObject({ quantity: 0, ordered: 0, reorder: 0 })
    expect(article).not.toHaveProperty('purchaseCents')
    const offers = await query('list_quotes')
    expect(offers[0]).toMatchObject({ number: 'AN-1', status: 'Versendet', gross: 11900 })
    expect(JSON.stringify(offers)).not.toMatch(/Geheim|Privatweg|1234|Vertraulich/)
    const jobs = await query('list_jobs')
    expect(jobs[0]).toMatchObject({ number: 'AU-1', net: 0, missing: 0 })
    expect(JSON.stringify(jobs)).not.toContain('INTERNER TEXT')
    expect(await query('list_contacts')).toEqual([{ id: 'kontor', name: 'Kontor', kind: 'Kunde' }])
    const [plan] = await query('list_scenarios')
    expect(plan.months).toHaveLength(6)
    expect(plan.months[0].headroom).toBe(plan.months[0].base - 100)
    expect(names).not.toContain('approve')
    expect(names).not.toContain('finalizeMonth')
    expect(names).not.toContain('reverseEntry')
    const result = await client.callTool({ name: 'check_closing', arguments: { month: 2 } })
    const data = result.content as { text: string }[]
    expect(JSON.parse(data[0].text).months).toMatchObject([{ period: '2026-02', month: 2 }])
    expect(JSON.parse(data[0].text).review).toMatchObject({ scope: '2026-02', ready: 1 })
    const bank = await query('suggest_bank_matches')
    expect(bank.at(-1).receipt).toMatchObject({ document: 'doc', reference: 'HK-4435', days: 16 })
    const documents = await query('suggest_documents')
    expect(documents[0].reference).toBe('HK-4435')
    expect(JSON.stringify([documents, bank, data])).not.toContain('VERTRAULICHE NOTIZ')
    const reply = await client.callTool({
      name: 'ask_finance',
      arguments: { question: 'Was fehlt für den Monatsabschluss?', month: 2 },
    })
    expect(JSON.parse((reply.content as { text: string }[])[0].text)).toMatchObject({
      topic: 'closing',
      scope: '2026-02',
    })
    for (const name of names.filter(
      (n) =>
        ![
          'ask_finance',
          'propose_rule',
          'propose_booking',
          'create_invoice_draft',
          'import_bank_statement',
        ].includes(n)
    )) {
      const r = await client.callTool({ name, arguments: {} })
      expect(r.isError, name).not.toBe(true)
    }
    const r = await client.callTool({ name: 'create_invoice_draft', arguments: invoice })
    expect(r.isError).not.toBe(true)
    const s = (await app.inject({ url: '/api/state', headers })).json().state
    expect(s.invoices).toHaveLength(2)
    const payload = { revision: s.revision, action: { type: 'approve', id: s.drafts.at(-1).id } }
    const post = (auth: string) =>
      app.inject({
        method: 'POST',
        url: '/api/actions',
        headers: { authorization: 'Bearer ' + auth },
        payload,
      })
    expect((await post(reader)).statusCode).toBe(403)
    expect((await post(token)).json().invoices.at(-1).customer).toBe(customer)
    expect((await post(token)).statusCode).toBe(409)
  } finally {
    await client.close()
    await app.close()
    await db.close()
  }
})
it('stdio startet ohne Schreibwerkzeuge und bleibt im festgelegten Mandanten', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ob-v3-')),
    path = join(dir, 'test.sqlite')
  const db = sqlite(path)
  const s = demo(2026)
  s.company = 'Lokale Firma'
  await db.save('b', null, s)
  await db.close()
  const client = new Client({ name: 'Prüfung', version: '1' })
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['--import', 'tsx', 'apps/mcp/index.ts'],
        env: { OB_DB: path, OB_TENANT: 'b' },
      })
    )
    expect((await client.listTools()).tools).toHaveLength(26)
    const r = await client.callTool({ name: 'get_company', arguments: {} })
    expect(JSON.stringify(r)).toContain('Lokale Firma')
  } finally {
    await client.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
it('MCP-Zugang gibt keine Sicherungen oder Rohdaten über die REST-Schnittstelle frei', async () => {
  const db = sqlite(':memory:')
  await db.save('a', null, demo())
  const app = await createServer(
    db,
    [{ token, name: 'Assistent', role: 'draft', tenant: 'a', mcpOnly: true }],
    false
  )
  try {
    expect((await app.inject({ url: '/api/state', headers })).statusCode).toBe(401)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/mcp',
          headers: { ...headers, origin: 'https://foreign.invalid' },
        })
      ).statusCode
    ).toBe(403)
  } finally {
    await app.close()
    await db.close()
  }
})
