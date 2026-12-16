import { receiptBytes } from './receipt.ts'
import { it, expect, vi } from 'vitest'
import Fastify from 'fastify'
import { answer, classify, questions } from '../packages/reporting/assistant.ts'
import { monthReview, closingQuestion } from '../packages/reporting/month-review.ts'
import { monthStatus } from '../packages/accounting/closing.ts'
import { steps } from '../apps/web/month-guide.tsx'
import { demo } from '../packages/core/demo.ts'
import { empty, rule, schema, type Action, type State } from '../packages/core/schema.ts'
import { change } from '../packages/core/index.ts'
import { sqlite } from '../packages/database/server.ts'
import { modelConfig } from '../apps/server/assistant.ts'
import { createServer } from '../apps/server/server.ts'
import { suggest } from '../packages/automation/index.ts'
import { matchesRule, testRule } from '../packages/automation/rules.ts'
import { catalog, findDocuments, suggestion } from '../packages/documents/suggestions.ts'

const owner = { role: 'owner', tenant: 't', name: 'Test' } as const
const draft = { ...owner, role: 'draft' } as const
const apply = (s: State, a: Action) => schema.parse(change(s, a, owner))
it('erkennt alle Beispielthemen, lehnt unsichere Bereiche und andere Jahre ab', () => {
  const s = demo(2024)
  for (const [topic, values] of Object.entries(questions))
    for (const question of values) expect(classify(question), question).toBe(topic)
  expect(answer(s, 'Welche Belege fehlen im März?', 1)).toMatchObject({
    topic: 'proof',
    scope: '2024-03',
  })
  expect(answer(s, 'Was fehlt für den Monatsabschluss?', 2)).toMatchObject({
    topic: 'closing',
    month: 2,
  })
  expect(answer(s, 'Wie hoch ist der Umsatz im Februar?')).toMatchObject({
    scope: '2024-02',
    title: 'Umsatz · Februar 2024',
    facts: [{ label: 'Umsatz', value: 752000 }],
  })
  for (const q of ['Wetter in Hamburg', 'Gewinn 2023', 'Bank im Januar und März'])
    expect(answer(s, q).topic).toBe('unknown')
  expect(() => answer(s, 'Kontostand', 13)).toThrow()
  expect(s.revision).toBe(0)
})
it('lehnt Zeiträume, Bereiche und Steuerfragen ab, statt einen anderen Monat zu beantworten', () => {
  const s = demo(2024)
  for (const q of [
    'Umsatz seit März',
    'Umsatz bis März',
    'Gewinn ohne März',
    'Kontostand vor April',
    'Wie hoch war der Umsatz gestern?',
    'Umsatz diese Woche',
    'Umsatz in KW 12',
    'Umsatz 03/26',
    'Umsatz 03/23',
    'Umsatz am 12.03.',
    'Umsatz am 12.03.24',
    'Gewinn im H1',
    'Umsatz im ersten Quartal',
    'Quartalsumsatz',
    'Wie viel Steuern müssen wir zahlen?',
    'Was schulden wir dem Finanzamt?',
    'Gewerbesteuer im März',
  ])
    expect(answer(s, q).topic, q).toBe('unknown')
  expect(answer(s, 'Umsatz 03/24')).toMatchObject({ scope: '2024-03', month: 3 })
  expect(answer(s, 'Umsatz 3.2024')).toMatchObject({ scope: '2024-03' })
  expect(answer(s, 'Wie hoch ist der Umsatz im Februar?')).toMatchObject({ scope: '2024-02' })
  expect(answer(s, 'Was müssen wir noch bezahlen?').topic).toBe('invoices')
})
it('sendet nur explizit bestätigte Kennzahlen an das konfigurierte Modell', async () => {
  const provider = Fastify()
  const calls: string[] = []
  provider.post('/complete', async (req) => {
    calls.push(JSON.stringify(req.body))
    return { choices: [{ message: { content: 'Testantwort' } }] }
  })
  const origin = await provider.listen({ host: '127.0.0.1', port: 0 })
  vi.stubEnv('OB_AI_URL', origin + '/complete')
  vi.stubEnv('OB_AI_TENANT', 't')
  vi.stubEnv('OB_AI_MODEL', 'lokal')
  const s = demo(2024)
  const db = sqlite(':memory:')
  await db.save('t', null, s)
  const token = 'z'.repeat(48),
    headers = { authorization: 'Bearer ' + token }
  const app = await createServer(
    db,
    [{ ...owner, token, workspaces: [{ tenant: 'b', role: 'owner' }] }],
    false
  )
  try {
    const question = 'Wer schuldet uns Geld?'
    const result = answer(s, question, 2)
    if (result.topic === 'unknown') throw Error('Keine Antwort')
    expect(result.rows.map((r) => r.text).join(' ')).toContain('Nordwerk')
    const { title, scope, facts } = result
    const model = (await app.inject({ url: '/api/state', headers })).json().model
    const body = {
      question,
      month: 2,
      tenant: 't',
      revision: 0,
      model,
      confirm: true,
      preview: JSON.stringify({ title, scope, facts }),
    }
    const request = (overrides: object = {}, tenant = 't') =>
      app.inject({
        method: 'POST',
        url: '/api/assistant',
        headers: { ...headers, 'x-openbilanz-tenant': tenant },
        payload: { ...body, ...overrides },
      })
    expect((await request({ confirm: false })).statusCode).toBe(400)
    expect((await request({ model: 'other' })).statusCode).toBe(403)
    expect((await request({ tenant: 'b' }, 'b')).statusCode).toBe(403)
    expect((await request({ revision: 2 })).statusCode).toBe(409)
    expect((await request({ preview: '{}' })).statusCode).toBe(409)
    expect(calls).toHaveLength(0)
    expect((await request()).json()).toEqual({ text: 'Testantwort' })
    expect(calls).toHaveLength(1)
    expect(calls[0]).not.toMatch(/Hafenblick|Nordwerk|Wer schuldet|Studio Elbe|Atelier/)
    expect(JSON.parse(calls[0]).messages[1].content).toBe(body.preview)
    const month = monthReview(s, 2)
    const preview = JSON.stringify({ title: month.title, scope: month.scope, facts: month.facts })
    expect((await request({ question: closingQuestion, preview })).json()).toEqual({
      text: 'Testantwort',
    })
    expect(JSON.parse(calls[1]).messages[1].content).toBe(preview)
    expect(calls[1]).not.toMatch(/Hafenblick|Nordwerk|Bürobedarf|Studio Elbe|Atelier/)
    expect((await db.read('t'))?.revision).toBe(0)
    expect(() => modelConfig({ OB_AI_URL: 'http://example.org/chat' })).toThrow('Modell-URL')
  } finally {
    vi.unstubAllEnvs()
    await app.close()
    await provider.close()
    await db.close()
  }
})
it('testet Regelgrenzen, Richtung und Vorrang vor der Freigabe', () => {
  let s = demo(2024)
  const original = structuredClone(s.entries)
  const row = s.bank[0]
  const payload = {
    contains: 'Cloud',
    minCents: 4990,
    maxCents: 4990,
    incoming: false,
    account: '6310',
  }
  expect(matchesRule(payload, row)).toBe(true)
  expect(matchesRule(payload, { ...row, incoming: true })).toBe(false)
  for (const cents of [4991, 4989]) expect(matchesRule(payload, { ...row, cents })).toBe(false)
  expect(rule.safeParse({ ...payload, minCents: 4991 }).success).toBe(false)
  expect(testRule(s, payload)).toMatchObject([{ prior: 'Hetzner' }])
  s = change(s, { type: 'rule', payload }, draft)
  const id = s.drafts.at(-1)!.id
  expect(s.rules).toHaveLength(1)
  s = apply(s, { type: 'approve', id })
  expect(suggest(s, row).account).toBe('6805')
  expect(() => change(s, { type: 'moveRule', id, up: true }, draft)).toThrow('Berechtigung')
  s = apply(s, { type: 'moveRule', id, up: true })
  expect(suggest(s, row).account).toBe('6310')
  s = apply(s, { type: 'pauseRule', id, paused: true })
  expect(suggest(s, row).account).toBe('6805')
  const replace = { type: 'rule', replace: id, payload: { ...payload, account: '6815' } } as const
  s = change(s, replace, draft)
  expect(() => change(s, replace, draft)).toThrow('Änderung')
  s = apply(s, { type: 'approve', id: s.drafts.at(-1)!.id })
  expect(s.rules[0]).toMatchObject({ paused: true, account: '6815' })
  expect(s.rules).toHaveLength(2)
  expect(s.entries).toEqual(original)
})
it('speichert mehrere Belege gemeinsam und trennt Entwurf, Zuordnung und offene Dateien', () => {
  const s = empty('Nord', 2024)
  const a = {
    name: 'Rechnung.pdf',
    mime: 'application/pdf' as const,
    ...receiptBytes('a'),
    text: 'Hafenwerk Rechnung 03.02.2024\nGesamt 23,00 EUR',
  }
  const b = {
    ...a,
    name: 'Bild.png',
    mime: 'image/png' as const,
    text: 'Garten',
    ...receiptBytes(Buffer.from('89504e470d0a1a0a000102', 'hex')),
  }
  expect(() => apply(s, { type: 'documents', payload: [a, a] })).toThrow('existiert')
  expect(s.documents).toHaveLength(0)
  expect(() => change(s, { type: 'documents', payload: [a, b] }, draft)).toThrow('Berechtigung')
  let saved = apply(s, { type: 'documents', payload: [a, b] })
  saved.rules.push({ id: 'r', incoming: false, contains: 'Hafenwerk', account: '6310', maxCents: 4000 })
  expect(suggestion(saved, saved.documents[0]).account).toBeUndefined()
  saved = apply(saved, {
    type: 'booking',
    payload: {
      date: '2024-02-03',
      text: 'Büromiete',
      cents: 2300,
      debit: '6310',
      credit: '1800',
      document: saved.documents[0].id,
    },
  })
  const rows = catalog(saved)
  expect(findDocuments(rows, 'hafenWERK', 'Im Entwurf', 'application/pdf')).toHaveLength(1)
  expect(findDocuments(rows, '23,00', '', 'image/png')).toHaveLength(0)
  expect(findDocuments(rows, '', 'Offen', '')).toHaveLength(1)
  saved = apply(saved, { type: 'approve', id: saved.drafts[0].id })
  expect(findDocuments(catalog(saved), 'Büromiete', 'Zugeordnet', '')).toHaveLength(1)
})
it('zeigt im Leitfaden die tatsächlich blockierenden Vorgänge des gewählten Monats', () => {
  const s = demo(2024)
  for (const m of [1, 2, 12]) {
    const state = monthStatus(s, m)
    const checks = steps(state)
    expect(checks.map((x) => x.count)).toEqual([
      state.drafts,
      state.unmatched,
      state.missing,
      state.invalid,
    ])
    expect(checks.some((x) => x.count && !x.optional)).toBe(!state.canClose)
  }
})

it('beantwortet einzelne Kennzahlen für Monatskürzel und verwechselt sie nicht mit dem ganzen Jahr', () => {
  const s = demo(2024)
  for (const period of ['jan 2024', 'Jan. 2024', 'Januar', '01/2024', '2024-01', '1.2024']) {
    expect(answer(s, 'wie viel umsatz gab es ' + period + ' ?', 9)).toMatchObject({
      title: 'Umsatz · Januar 2024',
      month: 1,
      scope: '2024-01',
      facts: [{ label: 'Umsatz', value: 680000 }],
    })
  }
  expect(answer(s, 'Umsatz 2024', 2)).toMatchObject({
    title: 'Umsatz · 2024',
    scope: 'Geschäftsjahr 2024',
  })
  expect(answer(s, 'Gewinn Mrz 2024', 1)).toMatchObject({
    scope: '2024-03',
    facts: [{ label: 'Ergebnis' }],
  })
  expect(answer(s, 'Kontostand Sept. 2024', 2)).toMatchObject({
    month: 9,
    facts: [{ label: 'Bankbestand' }],
  })
  for (const q of [
    'Umsatz 13/2024',
    'Umsatz Jan 2023',
    'Umsatz Dezember und Jan',
    'Umsatzsteuer Januar',
    'Umsatz im Q1',
    'Umsatz 02.01.2024',
  ])
    expect(answer(s, q).topic, q).toBe('unknown')
  expect(answer(empty('Firma', 2026), 'wie viel umsatz gab es jan 2026 ?', 12)).toMatchObject({
    title: 'Umsatz · Januar 2026',
    scope: '2026-01',
    facts: [{ label: 'Umsatz', value: 0 }],
    note: expect.stringContaining('keine Erlöse'),
  })
})
