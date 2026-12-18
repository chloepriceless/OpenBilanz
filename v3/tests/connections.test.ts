import { it, expect, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { change } from '../packages/core/index.ts'
import { empty, schema, type State, type Action } from '../packages/core/schema.ts'
import { sqlite, database } from '../packages/database/server.ts'
import { createServer } from '../apps/server/server.ts'
import { qontoRows, attachments } from '../apps/server/connectors.ts'
import { services } from '../apps/server/services.ts'
import { papers } from '../packages/sdk/services.ts'
import { randomUUID } from 'node:crypto'

const owner = { tenant: 'werk', name: 'Ada', role: 'owner', token: 'a'.repeat(44) } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
const address = { street: 'Weg 1', zip: '24103', city: 'Kiel' }
const date = '2026-02-01'
function sample() {
  let s = run(empty('Werkstatt', 2026, 'solo'), {
    type: 'stationery',
    payload: {
      address,
      email: 'office@example.org',
      phone: '',
      tax: 'Muster',
      iban: 'DE89370400440532013000',
      footer: 'Test',
      accent: '#108779',
    },
  })
  s = run(s, { type: 'smallBusiness', enabled: true })
  s = run(s, {
    type: 'contact',
    payload: {
      name: 'Muster',
      kind: 'Kunde',
      email: 'kunde@example.org',
      phone: '',
      notes: 'Privat',
      address,
    },
  })
  s = run(s, {
    type: 'quote',
    payload: {
      customer: 'Muster',
      contactId: s.contacts[0].id,
      description: 'Wartung',
      address,
      number: 'A-1',
      date,
      validUntil: '2099-12-31',
      lines: [{ text: 'Arbeit', quantity: 1, rate: 0, unitCents: 3000 }],
    },
  })
  return s
}
const txn = {
  transaction_id: 'one',
  bank_account_id: 'eu',
  status: 'completed',
  side: 'credit',
  label: 'Test',
  settled_at: '2026-01-31T23:30:00Z',
  amount_cents: 129,
  currency: 'EUR',
}
const incomingEmail = Buffer.from(
  [
    'Content-Type: multipart/mixed; boundary=example',
    '',
    '--example',
    'Content-Type: application/pdf',
    'Content-Disposition: attachment; filename="../Test.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from('%PDF-1.6 test').toString('base64'),
    '--example--',
    '',
  ].join('\r\n')
)
it('liest Qonto seitenweise, berücksichtigt Ortszeit und erkennt offene Importe', async () => {
  const s = sample()
  const request = vi.fn(async (url: URL | RequestInfo) => {
    const page = Number(new URL(String(url)).searchParams.get('page'))
    return Response.json({
      transactions: [txn, { ...txn, transaction_id: 'skip', status: 'pending' }],
      meta: { current_page: page, next_page: page === 1 ? 2 : null },
    })
  })
  const p = await qontoRows(s, 2, 'eu', 'test', request)
  expect(p).toEqual([{ date, cents: 129, text: 'Test', incoming: true, sourceId: 'qonto:one' }])
  expect(request).toHaveBeenCalledTimes(2)
  expect(await qontoRows(run(s, { type: 'bank', payload: p }), 2, 'eu', 'test', request)).toEqual([])
  await expect(qontoRows(s, 2, 'foreign', 'test', request)).rejects.toThrow('Konto')
})
it('liest nur Dateianhänge mit unterstützter Signatur und bereinigt Pfade', async () => {
  expect(await attachments(incomingEmail, ['nicht-freigegeben@example.org'])).toEqual([])
  const files = await attachments(incomingEmail)
  expect(files).toHaveLength(1)
  expect(files[0]).toMatchObject({ name: 'Test.pdf', mime: 'application/pdf', text: '' })
  expect(await attachments(Buffer.from(incomingEmail.toString().replace('JVBER', 'QUFBQ')))).toEqual([])
})
it('bindet IMAP, Bankabruf und Versand an die Firma, gespeicherte Vorlage und Revision', async () => {
  const db = sqlite(':memory:')
  try {
    const s = run(sample(), {
      type: 'mailTemplate',
      kind: 'quote',
      payload: { subject: '{{Typ}} {{Nummer}}', body: 'Hallo {{Kunde}}' },
    })
    await db.save('werk', null, s)
    const send = vi.fn(async () => {})
    const io = {
      incoming: async () => attachments(incomingEmail),
      outgoing: send,
      qontoRows: async () => [
        { date, cents: 129, text: 'Test', incoming: true, sourceId: 'qonto:one' },
      ],
    }
    const api = services(
      db,
      {
        OB_CONNECT_TENANT: 'werk',
        OB_IMAP_SENDERS: 'lieferant@example.org',
        OB_IMAP_HOST: 'example.org',
        OB_IMAP_USER: 'u',
        OB_IMAP_PASS: 'p',
        OB_MAIL_INTERVAL: '10',
        OB_SMTP_HOST: 'example.org',
        OB_SMTP_PASS: 'p',
        OB_SMTP_USER: 'u',
        OB_SMTP_FROM: 'office@example.org',
        OB_QONTO_ACCOUNT: 'eu',
        OB_QONTO_TOKEN: '123',
      },
      io
    )
    const request = {
      type: 'send',
      confirm: true,
      paper: papers(s)[0].scope,
      email: 'kunde@example.org',
    }
    const input = { tenant: 'werk', revision: s.revision, request }
    expect(api.minutes).toBe(10)
    await expect(
      api.owner(owner, { ...input, request: { ...request, email: 'anderer@example.org' } })
    ).rejects.toThrow()
    await expect(api.owner(owner, { ...input, tenant: 'z' })).rejects.toThrow()
    expect(send).not.toHaveBeenCalled()
    await api.owner(owner, input)
    expect(send).toHaveBeenCalledWith(
      expect.anything(),
      request.email,
      'Angebot A-1',
      'Hallo Muster',
      expect.any(Uint8Array)
    )
    await expect(api.owner(owner, input)).rejects.toThrow()
    expect(send).toHaveBeenCalledTimes(1)
    const saved = db.save.bind(db)
    const simulate = vi.spyOn(db, 'save').mockImplementation(async (...args) => {
      if (args[2].log.at(-1)?.action.endsWith('an Mailserver übergeben')) throw Error('Konflikt')
      return saved(...args)
    })
    await expect(
      api.owner(owner, { ...input, revision: (await db.read('werk'))!.revision })
    ).rejects.toThrow('Konflikt')
    simulate.mockRestore()
    expect(send).toHaveBeenCalledTimes(2)
    await expect(
      api.owner(owner, { ...input, revision: (await db.read('werk'))!.revision })
    ).rejects.toThrow('Versandstatus')
    expect(send).toHaveBeenCalledTimes(2)
    await api.inbox()
    const result = (await db.read('werk'))!
    expect(result.documents[0].name).toBe('Test.pdf')
    await api.owner(owner, { ...input, revision: result.revision, request: { type: 'bank', month: 2 } })
    expect((await db.read('werk'))?.drafts[0].value.type).toBe('bank')
  } finally {
    await db.close()
  }
})
it('begrenzt Links auf ein Angebot, prüft Rollen und verhindert zweite Entscheidungen', async () => {
  const db = sqlite(':memory:'),
    s = sample()
  const reader = { ...owner, role: 'read' as const, token: 'b'.repeat(44) }
  const app = await createServer(db, [owner, reader], false)
  try {
    await db.save('werk', null, s)
    const post = (path: string, token: string, payload: object) =>
      app.inject({ method: 'POST', url: path, headers: { authorization: 'Bearer ' + token }, payload })
    const payload = {
      tenant: 'werk',
      revision: s.revision,
      request: { type: 'share', days: 1, scope: { kind: 'quote', id: s.quotes[0].id } },
    }
    expect((await post('/api/services', reader.token, payload)).statusCode).toBe(403)
    const { token } = (await post('/api/services', owner.token, payload)).json()
    expect(token).toHaveLength(43)
    expect((await post('/api/services', token, payload)).statusCode).toBe(401)
    const view = await post('/exchange', token, { type: 'view' })
    expect(view.body).not.toContain('Privat')
    expect(view.json().title).toBe('Angebot A-1')
    const pdf = await post('/exchange', token, { type: 'download' })
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-')
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = Date.now()
    vi.setSystemTime(now + 86401000)
    expect((await post('/exchange', token, { type: 'view' })).statusCode).toBe(403)
    vi.setSystemTime(now)
    const g = (await db.links.list('werk'))[0]
    expect(JSON.stringify(g)).not.toContain(token)
    vi.setSystemTime(new Date('2026-02-04T10:00:00Z'))
    const input = { type: 'decision', name: 'Muster', status: 'Angenommen' }
    expect((await post('/exchange', token, input)).statusCode).toBe(200)
    expect((await post('/exchange', token, input)).statusCode).toBe(403)
    expect((await db.read('werk'))?.quotes[0].history?.[0].status).toBe('Angenommen')
    expect(await db.links.revoke('fremd', g.id)).toBe(false)
    expect(await db.links.revoke('werk', g.id)).toBe(true)
    expect((await post('/exchange', token, { type: 'view' })).statusCode).toBe(403)
  } finally {
    vi.useRealTimers()
    await app.close()
    await db.close()
  }
})
it('erhält den Steuerstatus einer ausgestellten Rechnung im Portal', async () => {
  const db = sqlite(':memory:')
  try {
    let s = sample()
    s = run(s, {
      type: 'invoice',
      payload: {
        customer: 'Muster',
        direction: 'out',
        description: 'Reparatur',
        due: date,
        cents: 12000,
        contactId: s.contacts[0].id,
      },
    })
    s = run(s, { type: 'approve', id: s.drafts[0].id })
    const issue = {
      type: 'issue',
      id: s.invoices[0].id,
      number: 'RE-1',
      service: date,
      date,
      address,
      rate: 0,
    } as const
    expect(() => run(s, { ...issue, rate: 19 })).toThrow()
    s = run(s, issue)
    s = run(s, { type: 'smallBusiness', enabled: false })
    expect(s.letters[0].small).toBe(true)
    await db.save('werk', null, s)
    const api = services(db, {})
    const { token } = await api.owner(owner, {
      tenant: 'werk',
      revision: s.revision,
      request: { type: 'share', days: 1, scope: { kind: 'invoice', id: issue.id } },
    })
    const result = await api.exchange(token!, { type: 'download' })
    expect(result.data?.subarray(0, 5).toString()).toBe('%PDF-')
    await expect(
      api.exchange(token!, { type: 'decision', name: 'Max', status: 'Angenommen' })
    ).rejects.toThrow()
  } finally {
    await db.close()
  }
})
it('liefert eine explizite DATEV-Monatsfreigabe und sperrt sie nach Änderung', async () => {
  const db = sqlite(':memory:')
  try {
    const s = sample()
    s.entries.push({
      id: 'pay',
      date,
      text: 'Betrieb',
      debit: '6815',
      credit: '1800',
      cents: 10000,
      locked: false,
    })
    await db.save('werk', null, s)
    const api = services(db, {})
    const { token } = await api.owner(owner, {
      tenant: 'werk',
      revision: s.revision,
      request: {
        type: 'share',
        days: 7,
        scope: { kind: 'advisor', month: 2, advisor: '1', client: '2', attachments: false },
      },
    })
    const zip = unzipSync((await api.exchange(token!, { type: 'download' })).data!)
    expect(strFromU8(zip['DATEV-Zuordnung.csv'])).toContain('EXTF_2026-02.csv')
    expect(zip['EXTF_2026-02.csv']).toBeTruthy()
    await expect(db.save('werk', s.revision, { ...s, revision: s.revision + 1 })).rejects.toThrow(
      'Prüfkette'
    )
    await db.save(
      'werk',
      s.revision,
      run(s, { type: 'reverseEntry', id: 'pay', date, reason: 'Fehlbuchung' })
    )
    await expect(api.exchange(token!, { type: 'download' })).rejects.toThrow('Stand')
  } finally {
    await db.close()
  }
})
it.runIf(!!process.env.DATABASE_URL)('verwaltet Freigaben auch in PostgreSQL', async () => {
  const db = await database()
  try {
    const id = randomUUID(),
      digest = randomUUID()
    const g = {
      id,
      title: 'Test',
      expires: new Date().toISOString(),
      tenant: id,
      signature: id,
      scope: { kind: 'quote' as const, id },
    }
    await db.links.add(g, digest)
    expect(await db.links.find(digest)).toEqual(g)
    expect(await db.links.list(id)).toEqual([g])
    expect(await db.links.revoke(id, id)).toBe(true)
    expect(await db.links.find(digest)).toBeUndefined()
  } finally {
    await db.close()
  }
})
