import { z } from 'zod'
import { attachment, check } from '../core/schema.ts'
import { decode, digest, encode, migrationMac, seal, unseal, type Principal } from './crypto.ts'
import type { Call } from './types.ts'

const key = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const destination = z.strictObject({
  version: z.literal(1),
  domain: z
    .string()
    .regex(/^(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,24}$/)
    .max(253),
  box: z.uuid(),
  channel: z.uuid(),
  recipient: key,
  secret: key,
})
export type Destination = z.infer<typeof destination>
export const delivery = z.strictObject({
  channel: z.uuid(),
  id: key,
  ephemeral: key,
  data: z
    .string()
    .min(40)
    .max(9200000)
    .regex(/^[A-Za-z0-9_-]+$/),
})
export type Delivery = z.infer<typeof delivery>
export type Receipt = z.infer<typeof attachment>
export type Queue = { channel?: string; active: boolean; items: { id: string; created: number }[] }

// Only the customer's unlocked vault can derive this receiver's private key.
// The separate sender secret authenticates envelopes and never goes to the relay.
async function receiver(p: Principal, box: string, channel: string) {
  check(p.owner, 'Nur für Inhaber.')
  const derive = (purpose: string) =>
    migrationMac(p.key, JSON.stringify(['ob-inbox-1', purpose, p.org, box, channel]))
  const seed = decode(await derive('recipient'))
  const der = new Uint8Array([48, 46, 2, 1, 0, 48, 5, 6, 3, 43, 101, 110, 4, 34, 4, 32, ...seed])
  const sk = await crypto.subtle.importKey('pkcs8', der, 'X25519', true, ['deriveBits'])
  const recipient = (await crypto.subtle.exportKey('jwk', sk)).x!
  return {
    sk,
    config: destination.parse({
      version: 1,
      domain: p.org,
      box,
      channel,
      recipient,
      secret: await derive('sender'),
    }),
  }
}
export const uploadToken = (c: Destination) =>
  migrationMac(c.secret, JSON.stringify(['ob-inbox-upload-1', c.domain, c.box, c.channel, c.recipient]))
const receiptId = (c: Destination, doc: Receipt) => migrationMac(c.secret, 'ob-inbox-id-1:' + doc.hash)
function context(c: Destination, id: string, ephemeral: string) {
  return ['ob-inbox-v1', c.domain, c.box, c.channel, c.recipient, id, ephemeral]
}
async function shared(c: Destination, sk: CryptoKey, other: string) {
  const pk = await crypto.subtle.importKey('raw', decode(other), 'X25519', false, [])
  const bits = await crypto.subtle.deriveBits({ name: 'X25519', public: pk }, sk, 256)
  return migrationMac(c.secret, 'ob-inbox-key-1:' + encode(new Uint8Array(bits)))
}
export async function encryptReceipt(c: Destination, doc: Receipt): Promise<Delivery> {
  const pair = (await crypto.subtle.generateKey('X25519', false, ['deriveBits'])) as CryptoKeyPair
  const ephemeral = encode(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
  const id = await receiptId(c, doc)
  const data = await seal(
    await shared(c, pair.privateKey, c.recipient),
    context(c, id, ephemeral),
    JSON.stringify(attachment.parse(doc))
  )
  return delivery.parse({ id, channel: c.channel, ephemeral, data })
}
export function intake(p: Principal, box: string, call: Call) {
  return {
    list: () => call<Queue>('inboxList', { box }),
    async setup() {
      const channel = crypto.randomUUID()
      const { config } = await receiver(p, box, channel)
      await call('inboxSetup', { box, channel, verifier: await digest(await uploadToken(config)) })
      return config
    },
    stop: (channel: string) => call('inboxStop', { box, channel }),
    async read(channel: string, id: string) {
      const packet = delivery.parse(await call('inboxRead', { box, channel, id }))
      check(packet.channel === channel && packet.id === id, 'Zustellung prüfen.')
      const { sk, config } = await receiver(p, box, channel)
      const clear = await unseal(
        await shared(config, sk, packet.ephemeral),
        context(config, id, packet.ephemeral),
        packet.data
      )
      const doc = attachment.parse(JSON.parse(clear))
      check(id === (await receiptId(config, doc)), 'Belegkennung prüfen.')
      return doc
    },
    remove: (channel: string, id: string) => call('inboxRemove', { box, channel, id }),
  }
}
export type Intake = ReturnType<typeof intake>
