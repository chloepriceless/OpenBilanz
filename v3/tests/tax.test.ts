import { expect, it } from 'vitest'
import { deadlines } from '../packages/tax/index.ts'
import { change } from '../packages/core/index.ts'
import { empty, schema, type State, type Action } from '../packages/core/schema.ts'

const owner = { tenant: 'werk', name: 'Ada', role: 'owner', token: 'a'.repeat(44) } as const
const run = (s: State, a: Action) => schema.parse(change(s, a, owner))
type Deadline = { art: string; frist: string; paragraph: string }
const ustva = (s: State, day: string) =>
  (deadlines(s, day) as unknown as Deadline[]).filter((f) => f.art === 'ustva')

it('omits the monthly VAT deadline for v3 small businesses (§ 19 UStG)', () => {
  const s = empty('Werkstatt', 2026)
  expect(ustva(s, '2026-05-20')).toHaveLength(1)
  const small = run(s, { type: 'smallBusiness', enabled: true })
  expect(ustva(small, '2026-05-20')).toEqual([])
  expect(ustva(run(small, { type: 'smallBusiness', enabled: false }), '2026-05-20')).toHaveLength(1)
})

it('lets the v3 setting win over migrated v2 master data', () => {
  const s = schema.parse({ ...empty('Werkstatt', 2026), original: { firm: { kleinunternehmer: 'ja' }, closing: {} } })
  expect(ustva(s, '2026-05-20')).toEqual([])
  expect(ustva(run(s, { type: 'smallBusiness', enabled: false }), '2026-05-20')).toHaveLength(1)
})

it('moves a VAT deadline on a weekend or public holiday to the next working day', () => {
  const s = empty('Werkstatt', 2026)
  const [oct] = ustva(s, '2026-10-01')
  expect(oct.frist).toBe('2026-10-12')
  expect(oct.paragraph).toMatch(/108 Abs\. 3 AO/)
  expect(ustva(s, '2026-10-11')[0].frist).toBe('2026-10-12')
  expect(ustva(s, '2026-05-20')[0].frist).toBe('2026-06-10')
})
