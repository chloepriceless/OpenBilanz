import { schema, type State } from '../core/schema.ts'
import { authorizationText, policyText } from './types.ts'
import type { Grant, Header, Pointer, Snapshot } from './types.ts'

const utf = new TextEncoder()
const label = (fields: unknown[]) => utf.encode(JSON.stringify(['OpenBilanz Vault', 1, ...fields]))
export function encode(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 16384)
    binary += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
export function decode(text: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(text)) throw Error('Ungültige Kodierung.')
  const bytes = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0)
  )
  if (encode(bytes) !== text) throw Error('Ungültige Kodierung.')
  return bytes
}
export const randomKey = () => encode(crypto.getRandomValues(new Uint8Array(32)))
export async function digest(text: string) {
  return encode(new Uint8Array(await crypto.subtle.digest('SHA-256', utf.encode(text))))
}
// RFC 8410 PKCS#8 private key prefix for a 32-byte Ed25519 seed.
export async function signer(key: string, org: string, uid: string) {
  const seed = await derive(key, ['sign-v1', org, uid])
  const der = new Uint8Array([48, 46, 2, 1, 0, 48, 5, 6, 3, 43, 101, 112, 4, 34, 4, 32, ...seed])
  const sk = await crypto.subtle.importKey('pkcs8', der, 'Ed25519', true, ['sign'])
  const verifier = (await crypto.subtle.exportKey('jwk', sk)).x!
  return {
    verifier,
    sign: async (message: string) =>
      encode(new Uint8Array(await crypto.subtle.sign('Ed25519', sk, utf.encode(message)))),
  }
}
export async function migrationMac(secret: string, message: string) {
  const k = await crypto.subtle.importKey(
    'raw',
    utf.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  return encode(new Uint8Array(await crypto.subtle.sign('HMAC', k, utf.encode(message))))
}
async function derive(secret: string, fields: string[]) {
  const bytes = decode(secret)
  if (bytes.length !== 32) throw Error('Schlüssellänge prüfen.')
  const key = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveBits'])
  bytes.fill(0)
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: label(['key']), info: label(fields) },
      key,
      256
    )
  )
}
export async function memberKey(root: string, org: string, uid: string) {
  return encode(await derive(root, ['person', org, uid]))
}
export const proof = (key: string, org: string) => digest(JSON.stringify(['ob-verify-1', org, key]))
async function aes(secret: string, context: string[]) {
  const bytes = await derive(secret, context)
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
  bytes.fill(0)
  return key
}
export async function seal(secret: string, context: string[], value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await aes(secret, context)
  const bytes = utf.encode(value)
  try {
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: label(context) },
      key,
      bytes
    )
    return encode(iv) + encode(new Uint8Array(ct))
  } finally {
    bytes.fill(0)
  }
}
export async function unseal(secret: string, context: string[], box: string) {
  const key = await aes(secret, context)
  const clear = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decode(box.slice(0, 16)), additionalData: label(context) },
      key,
      decode(box.slice(16))
    )
  )
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(clear)
  } finally {
    clear.fill(0)
  }
}
export type Principal = { key: string; org: string; uid: string; owner: boolean; author?: string }
const header = (org: string, h: Header) => ['state', org, h.box, h.generation, String(h.seq), h.prior]
async function ownerKey(p: Principal, h: Header) {
  if (!p.owner) throw Error('Nur für Inhaber.')
  return encode(await derive(p.key, ['workspace', p.org, h.box, h.generation]))
}
const wrapInfo = (org: string, h: Header, g: Omit<Grant, 'wrap'>) => [
  'access',
  org,
  h.box,
  h.generation,
  g.uid,
  g.access,
  ...(g.author ? [g.author] : []),
]
export async function grants(p: Principal, h: Header, team: Omit<Grant, 'wrap'>[]) {
  const secret = await ownerKey(p, h)
  const result: Grant[] = await Promise.all(
    team.map(async ({ uid, access }) => {
      const member = await memberKey(p.key, p.org, uid)
      const fields = { uid, access, author: p.author }
      return { ...fields, wrap: await seal(member, wrapInfo(p.org, h, fields), secret) }
    })
  )
  if (result.some((g) => g.access === 'write')) {
    const root = await signer(p.key, p.org, p.uid)
    if (p.author !== root.verifier) throw Error('Inhaberschlüssel weicht ab.')
    const policy = await digest(policyText(result))
    for (const grant of result) {
      if (grant.access !== 'write') continue
      const { verifier } = await signer(await memberKey(p.key, p.org, grant.uid), p.org, grant.uid)
      grant.certificate = await root.sign(authorizationText(p.org, h, policy, grant.uid, verifier))
    }
  }
  return result
}
async function fileKey(p: Principal, h: Header, access: Grant[]) {
  if (p.owner) return ownerKey(p, h)
  const g = access.find((g) => g.uid === p.uid)
  if (!g) throw Error('Freigabe fehlt.')
  if (g.author && g.author !== p.author) throw Error('Inhaberschlüssel weicht ab.')
  return unseal(p.key, wrapInfo(p.org, h, g), g.wrap)
}
export async function snapshot(
  p: Principal,
  state: State,
  prev?: Pointer,
  rotate = false,
  box = crypto.randomUUID() as string,
  objects?: { cache: Map<string, string>; put: (data: string) => Promise<string> }
): Promise<Snapshot> {
  const h: Header = {
    box: prev?.box ?? box,
    generation: prev && !rotate ? prev.generation : crypto.randomUUID(),
    seq: (prev?.seq ?? 0) + 1,
    prior: prev?.digest ?? '',
  }
  if (!p.owner && prev?.grants.find((g) => g.uid === p.uid)?.access !== 'write')
    throw Error('Nur Lesezugriff.')
  const secret = await fileKey(p, h, prev?.grants ?? [])
  const parsed = schema.parse(state)
  if (objects && parsed.documents.length) {
    const refs = new Set<string>()
    for (const doc of parsed.documents) {
      const ctx = ['receipt-v1', p.org, h.box, h.generation, doc.hash]
      const key = JSON.stringify(ctx)
      let ref = objects.cache.get(key)
      if (!ref) {
        const body = await seal(secret, ctx, doc.base64)
        ref = await objects.put(body)
        if (ref !== (await digest(body))) throw Error('Beleg wurde nicht bestätigt.')
        objects.cache.set(key, ref)
      }
      doc.base64 = ref
      refs.add(ref)
    }
    return {
      ...h,
      refs: [...refs],
      data: await seal(
        secret,
        header(p.org, h),
        JSON.stringify({ storage: 'objects-v1', state: parsed })
      ),
    }
  }
  return { ...h, data: await seal(secret, header(p.org, h), JSON.stringify(parsed)) }
}
export async function describeSnapshot(p: Principal, file: Snapshot, access: Grant[]) {
  const secret = await fileKey(p, file, access)
  const value = JSON.parse(await unseal(secret, header(p.org, file), file.data))
  const data = value.storage === 'objects-v1' ? value.state : value
  if (typeof data.company !== 'string' || !Number.isInteger(data.year))
    throw Error('Ungültiger Arbeitsstand.')
  return { company: data.company as string, year: data.year as number }
}
export async function readSnapshot(
  p: Principal,
  file: Snapshot,
  access: Grant[],
  objects?: { cache: Map<string, string>; get: (ref: string) => Promise<string> }
) {
  const secret = await fileKey(p, file, access)
  const raw = JSON.parse(await unseal(secret, header(p.org, file), file.data))
  if (raw.storage !== 'objects-v1') {
    if (file.refs?.length) throw Error('Unbekannte Belegverweise.')
    return schema.parse(raw)
  }
  const state = raw.state as State
  const refs = [...new Set(state.documents.map((d) => d.base64))]
  if (!objects || JSON.stringify(file.refs) !== JSON.stringify(refs))
    throw Error('Belegverweise prüfen.')
  const remember = new Map<string, string>()
  for (const doc of state.documents) {
    const ref = doc.base64
    const body = await objects.get(ref)
    if ((await digest(body)) !== ref) throw Error('Beleg unvollständig.')
    const ctx = ['receipt-v1', p.org, file.box, file.generation, doc.hash]
    doc.base64 = await unseal(secret, ctx, body)
    remember.set(JSON.stringify(ctx), ref)
  }
  const checked = schema.parse(state)
  for (const [key, ref] of remember) objects.cache.set(key, ref)
  return checked
}
export async function pointer(s: Snapshot, grants: Grant[]): Promise<Pointer> {
  const { data, refs: _, ...h } = s
  return { ...h, digest: await digest(data), grants }
}
export function checkHistory(
  previous: { seq: number; digest: string; generation?: string; policy?: string } | undefined,
  next: Pointer
) {
  if (
    previous &&
    (previous.seq > next.seq ||
      previous.seq + 1 < next.seq ||
      (previous.seq === next.seq && next.digest !== previous.digest) ||
      (previous.seq + 1 === next.seq && next.prior !== previous.digest) ||
      (next.writer &&
        previous.generation &&
        (next.generation !== previous.generation || next.policy !== previous.policy)))
  )
    throw Error('Abweichender oder älterer Stand. Synchronisierung angehalten.')
}
