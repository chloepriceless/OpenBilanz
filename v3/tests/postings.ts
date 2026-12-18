import { change } from '../packages/core/index.ts'
import { schema, type State, type Booking } from '../packages/core/schema.ts'

// Use the normal journal route to extend an already saved test workspace.
export function post(s: State, ...rows: Booking[]) {
  const owner = { tenant: 'werk', name: 'Ada', role: 'owner' } as const
  for (const { text, date, cents, debit, credit } of rows) {
    const draft = change(s, { type: 'booking', payload: { text, date, cents, debit, credit } }, owner)
    s = schema.parse(change(draft, { type: 'approve', id: draft.drafts.at(-1)!.id }, owner))
  }
  return s
}

// Deliberately model a backup produced before change records were introduced.
// No present-day monthly seals are allowed in such a fixture.
export function olderSnapshot(s: State) {
  if (s.seals.some((x) => x.format === 5)) throw Error('Kein historischer Teststand')
  const copy = structuredClone(s)
  delete copy.historyHash
  for (const event of copy.log) {
    delete event.changes
    delete event.prepared
    delete event.role
    delete event.accessId
    delete event.scope
  }
  return copy
}
