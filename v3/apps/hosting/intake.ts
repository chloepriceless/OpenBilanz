import { z } from 'zod'
import { timingSafeEqual } from 'node:crypto'
import { delivery, type Queue } from '../../packages/vault/intake.ts'
import { hash, type Storage, type Org } from './storage.ts'
import { requireThat, opaque } from './access.ts'

const setup = z.strictObject({ box: z.uuid(), channel: z.uuid(), verifier: opaque })
const route = setup.omit({ verifier: true })
const item = route.extend({ id: opaque })

export function deliver(db: Storage, org: Org, bearer: string, input: unknown, probe = false) {
  const channel = z.object({ channel: z.uuid() }).parse(input).channel
  const entry = org.receivers?.find((r) => r.channel === channel)
  requireThat(
    entry?.verifier && bearer && timingSafeEqual(Buffer.from(hash(bearer)), Buffer.from(entry.verifier))
  )
  requireThat(org.files.some((f) => f.box === entry.box && f.generation === entry.generation))
  if (probe) return {}
  const packet = delivery.parse(input)
  const rows = db.pending(org.domain, channel)
  if (rows.some((r) => r.id === packet.id)) return {}
  requireThat(rows.length < 100, 429)
  db.enqueue(org.domain, packet)
  requireThat(db.bytes(org.domain) <= 1024 ** 3 && db.inboxBytes(org.domain) <= 100_000_000, 413)
  return {}
}

export function manageInbox(db: Storage, org: Org, op: string, input: unknown) {
  const { box } = z.object({ box: z.uuid() }).parse(input)
  const head = org.files.find((f) => f.box === box)
  requireThat(head)
  const entry = org.receivers?.find((r) => r.box === box)
  const items = entry ? db.pending(org.domain, entry.channel) : []
  if (op === 'inboxList')
    return {
      channel: entry?.channel,
      active: !!entry?.verifier && entry.generation === head.generation,
      items,
    } satisfies Queue
  if (op === 'inboxSetup') {
    const config = setup.parse(input)
    requireThat(
      (!entry?.verifier || entry.generation !== head.generation) &&
        !items.length &&
        !org.receivers?.some((r) => r.channel === config.channel),
      409
    )
    org.receivers = [
      ...(org.receivers ?? []).filter((r) => r.box !== box),
      { ...config, generation: head.generation },
    ]
    db.save(org)
    return {}
  }
  requireThat(entry && route.strip().parse(input).channel === entry.channel, 409)
  if (op === 'inboxStop') {
    delete entry.verifier
    db.save(org)
    return {}
  }
  const { id, channel } = item.parse(input)
  requireThat(
    items.some((r) => r.id === id),
    404
  )
  if (op === 'inboxRead') return db.delivery(org.domain, channel, id)
  requireThat(op === 'inboxRemove')
  db.removeDelivery(org.domain, channel, id)
  return {}
}
