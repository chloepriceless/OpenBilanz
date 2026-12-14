import { action, check, id, proposal, today, type State, type Action } from './schema.ts'
import { valid, lookup, matches } from '../accounting/index.ts'
import { authorize, needed, type Actor } from '../permissions/index.ts'
import { fingerprint } from '../banking/index.ts'
function get<T extends { id: string }>(xs: T[], key: string) {
  const x = xs.find((x) => x.id === key)
  check(x, 'Eintrag fehlt oder wurde bereits verarbeitet')
  return x
}

export function change(state: State, input: Action, actor: Actor) {
  const a = action.parse(input)
  authorize(actor, needed(a))
  const s = structuredClone(state)
  const ref = 'id' in a ? a.id : id()
  let description: string = a.type
  const draft = proposal.safeParse(a)
  if (draft.success) {
    const value = draft.data
    if (value.type === 'booking') valid(s, value.payload)
    if (value.type === 'rule')
      check(lookup(value.payload.account) && value.payload.account !== '1800', 'Gegenkonto prüfen')
    check(
      !s.drafts.some((d) => JSON.stringify(d.value) === JSON.stringify(value)),
      'Identischer Entwurf bereits vorhanden'
    )
    s.drafts.push({ id: ref, by: actor.name, value })
  } else
    switch (a.type) {
      case 'approve':
      case 'reject': {
        const { value: v } = get(s.drafts, a.id)
        s.drafts = s.drafts.filter((d) => d.id !== a.id)
        description += ' ' + v.type
        if (a.type === 'reject') break
        switch (v.type) {
          case 'booking':
            valid(s, v.payload)
            if (v.payload.bank) get(s.bank, v.payload.bank).entry = ref
            s.entries.push({ ...v.payload, id: ref, locked: false })
            break
          case 'rule':
            s.rules.push({ id: ref, ...v.payload })
            break
          case 'invoice':
            s.invoices.push({ id: ref, ...v.payload })
            break
          case 'bank': {
            const before = s.bank.length
            const seen = new Set(s.bank.map(fingerprint))
            for (const row of v.payload) {
              check(row.date.startsWith(s.year + '-'), 'Bankdatum außerhalb des Geschäftsjahres')
              const hash = fingerprint(row)
              if (!seen.has(hash)) s.bank.push({ ...row, id: id() })
              seen.add(hash)
            }
            check(s.bank.length > before, 'Alle Bankumsätze bereits vorhanden')
            description += ' ' + (s.bank.length - before) + '/' + v.payload.length
          }
        }
        break
      }
      case 'match': {
        const r = get(s.bank, a.id),
          e = get(s.entries, a.entry)
        check(!r.entry && !s.bank.some((x) => x.entry === e.id) && matches(r, e), 'Zuordnung ungültig')
        r.entry = e.id
        break
      }
      case 'payment': {
        const i = get(s.invoices, a.id),
          e = get(s.entries, a.entry)
        check(
          !i.paidBy &&
            matches({ incoming: i.direction === 'out', cents: i.cents }, e) &&
            !s.invoices.some((x) => x.paidBy === e.id),
          'Zahlung nicht zuordenbar'
        )
        i.paidBy = e.id
        break
      }
      case 'remind': {
        const i = get(s.invoices, a.id)
        check(i.direction === 'out' && !i.paidBy && i.due < today(), 'Rechnung nicht überfällig')
        i.reminded = today()
        break
      }
      case 'item':
        s.items.push({ id: ref, ...a.payload })
        break
      case 'document':
        check(!s.documents.some((d) => d.hash === a.payload.hash), 'Datei existiert bereits')
        s.documents.push({ id: ref, ...a.payload })
        break
      case 'link': {
        const entry = get(s.entries, a.id)
        get(s.documents, a.document)
        check(!entry.document && !entry.proof, 'Bereits verknüpft')
        entry.document = a.document
        break
      }
      case 'closeMonth': {
        const inMonth = (d: string) => Number(d.slice(5, 7)) === a.month
        check(
          !s.closed.includes(a.month) &&
            !s.bank.some((r) => inMonth(r.date) && !r.entry) &&
            !s.drafts.some(
              (d) =>
                (d.value.type === 'booking' && inMonth(d.value.payload.date)) ||
                (d.value.type === 'bank' && d.value.payload.some((r) => inMonth(r.date)))
            ),
          'Offene Vorgänge oder Monat bereits geschlossen'
        )
        s.closed.push(a.month)
        description += ' ' + a.month
        break
      }
      case 'reopenMonth':
        s.closed = s.closed.filter((m) => m !== a.month)
        description += ' ' + a.month
        break
      default:
        throw Error('Aktion nicht unterstützt')
    }
  s.log.push({
    at: new Date().toISOString(),
    by: actor.name,
    action: description,
    ref,
    revision: ++s.revision,
  })
  return s
}
export interface Store {
  read(tenant: string): Promise<State | null>
  save(tenant: string, previous: number | null, s: State): Promise<void>
}
export async function execute(store: Store, actor: Actor, revision: number, input: Action) {
  const s = await store.read(actor.tenant)
  check(s && s.revision === revision, 'Daten geändert – bitte aktualisieren')
  const next = change(s, input, actor)
  await store.save(actor.tenant, s.revision, next)
  return next
}
