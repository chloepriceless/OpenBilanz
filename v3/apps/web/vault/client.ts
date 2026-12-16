import { intake, type Intake } from '../../../packages/vault/intake.ts'
import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'
import {
  checkHistory,
  describeSnapshot,
  signer,
  migrationMac,
  memberKey,
  decode,
  digest,
  encode,
  grants,
  pointer,
  proof,
  readSnapshot,
  seal,
  snapshot,
  unseal,
  type Principal,
} from '../../../packages/vault/crypto.ts'
import {
  passkeyWrapText,
  authorizationText,
  registration,
  message,
  policyText,
  type Link,
} from '../../../packages/vault/types.ts'
import type { Call, Grant, Identity, Index, Pointer, Snapshot } from '../../../packages/vault/types.ts'
import { action as parseAction } from '../../../packages/core/schema.ts'
import type { Suggestion } from '../../../packages/vault/types.ts'
import type { State, Action } from '../../../packages/core/schema.ts'
import { change } from '../../../packages/core/index.ts'
import type { Actor } from '../../../packages/permissions/index.ts'

export class RetryLater extends Error {}
const rotationSpace =
  'Der Speicher reicht nicht, um die Firmenschlüssel zu erneuern. Das Konto ist gesperrt, die Schlüssel sind aber noch nicht erneuert. Bitte Speicher freigeben oder den Support kontaktieren und den Vorgang danach wiederholen.'
export function endpoint(origin: string, token?: string): Call {
  return async (op, args = {}) => {
    const result = await fetch(origin + '/_vault', {
      method: 'POST',
      credentials: 'omit',
      keepalive: op === 'logout',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify({ op, args }),
      signal: AbortSignal.timeout(30000),
    })
    if (result.status === 429 && op === 'ownerMail')
      throw Error('Bitte warte mindestens eine Minute vor dem nächsten Versand.')
    if (result.status === 409 && op === 'ownerMail')
      throw Error('Bitte fordere einen neuen Bestätigungscode an.')
    if (result.status === 502 && op === 'stripeInvoices')
      throw Error('Rechnungen konnten nicht abgerufen werden. Bitte später erneut versuchen.')
    if (result.status === 502 && op.startsWith('stripe'))
      throw Error('Stripe-Test fehlgeschlagen. Testpreise, Schlüssel und Managed Payments prüfen.')
    if (result.status === 409 && op.startsWith('stripe'))
      throw Error('Testvorgang offen. Status aktualisieren oder bestehende Sitzung fortsetzen.')
    if (result.status === 429 || result.status >= 500)
      throw new RetryLater('Dienst vorübergehend nicht erreichbar. Bitte kurz warten.')
    if (result.status === 422 && op === 'invite')
      throw Error('Alle gebuchten Plätze sind belegt. Team aktualisieren oder Tarif anpassen.')
    if (result.status === 422 && (op === 'billing' || op === 'requestTier'))
      throw Error(
        'Zu viele Teamkonten für diesen Tarif. Auch offene Einladungen zählen. Bitte Belegung prüfen.'
      )
    if (result.status === 422 && op === 'verifyAlias')
      throw Error(
        'CNAME und TXT sind noch nicht bestätigt. Bitte beide Einträge prüfen und später erneut versuchen.'
      )
    if (result.status === 413 && op === 'rotationReserve') throw new Error(rotationSpace)
    if (result.status === 400 && op === 'requestAlias')
      throw Error('Gib eine eigene Subdomain ohne Protokoll und Pfad ein.')
    if (result.status === 422 && op === 'setNetworks')
      throw Error(
        'Deine aktuelle IP muss erlaubt bleiben. Prüfe bei DynDNS den Hostnamen und seine aktuelle IP.'
      )
    if (result.status === 400 && (op === 'setNetworks' || op === 'create'))
      throw Error('IP, Netz oder DynDNS-Namen prüfen. Maximal 32 Regeln und vier Hostnamen, kein /0.')
    if (!result.ok)
      throw Error(
        result.status === 409
          ? 'Stand geändert. Bitte neu öffnen oder Freigaben prüfen.'
          : result.status === 413
            ? 'Speichergrenze erreicht.'
            : result.status === 429
              ? 'Zu viele Anfragen. Bitte kurz warten.'
              : 'Zugang oder Anfrage nicht bestätigt.'
      )
    return result.json()
  }
}
type Flow = {
  flow: string
  options: PublicKeyCredentialCreationOptionsJSON
  uid: string
  legacy: boolean
  newOwner: boolean
  provider: boolean
}
export function begin(code: string) {
  return endpoint(location.origin)<Flow>('begin', { code })
}
// Extensions may provide buffers from another realm or a view into a larger buffer.
export function passkeyOutput(value: unknown) {
  if (!value || typeof value !== 'object') return
  const bytes = ArrayBuffer.isView(value)
    ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    : Object.prototype.toString.call(value) === '[object ArrayBuffer]'
      ? new Uint8Array(value as ArrayBuffer)
      : undefined
  if (bytes?.length === 32) return encode(bytes)
}
async function authenticate(reg?: Flow) {
  const api = endpoint(location.origin)
  const start =
    reg ?? (await api<{ flow: string; options: PublicKeyCredentialRequestOptionsJSON }>('begin'))
  const first = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode('OpenBilanz PRF v1 ' + location.origin)
  )
  const extensions = { prf: { eval: { first } } }
  const result = reg
    ? await startRegistration({
        optionsJSON: reg.options,
        overrideCreateOptions: (o) => ({ ...o, publicKey: { ...o.publicKey!, extensions } }),
      })
    : await startAuthentication({
        optionsJSON: start.options as PublicKeyCredentialRequestOptionsJSON,
        overrideGetOptions: (o) => ({ ...o, publicKey: { ...o.publicKey!, extensions } }),
      })
  // Never serialize the PRF output, including on browsers with credential.toJSON().
  const out = (result.clientExtensionResults as { prf?: { results?: { first?: ArrayBuffer } } }).prf
    ?.results?.first
  const prf = passkeyOutput(out)
  const response = {
    type: result.type,
    id: result.id,
    rawId: result.rawId,
    response: result.response,
    clientExtensionResults: {},
  }
  return { response, flow: start.flow, prf }
}
// Adding or removing passkeys needs a fresh confirmation in addition to the session.
export async function confirmPasskey() {
  const start = await endpoint(location.origin)<{
    flow: string
    options: PublicKeyCredentialRequestOptionsJSON
  }>('begin')
  const result = await startAuthentication({ optionsJSON: start.options })
  return {
    flow: start.flow,
    response: {
      type: result.type,
      id: result.id,
      rawId: result.rawId,
      response: result.response,
      clientExtensionResults: {},
    },
  }
}
export type Login = { org: string; session: Identity; call: Call; prf?: string; device?: string }
export async function signIn(reg?: Flow, key?: string): Promise<Login> {
  const { flow, response, prf } = await authenticate(reg)
  const org = location.hostname
  const sk = reg && key && !reg.provider ? await signer(key, org, reg.uid) : undefined
  const msg = sk ? registration(org, reg!.uid, flow, response.id, sk.verifier) : ''
  const session = await endpoint(location.origin)<Identity>('finish', {
    flow,
    response,
    verifier: sk?.verifier,
    sig: await sk?.sign(msg),
    auth: reg?.legacy && key ? await migrationMac(await proof(key, org), msg) : undefined,
  })
  return { org, session, call: endpoint(location.origin, session.token), device: response.id, prf }
}
// Normalize copy/paste artifacts only at the human input boundary. Never relax wire decoding.
export function pastedKey(input: string) {
  return input.replace(/[\s\u200b-\u200f\u00ad\u2060]/g, '').replace(/[\u2010-\u2015\u2212]/g, '-')
}
export function recoveryKey(input: string) {
  const key = pastedKey(input)
  if (key.length !== 43)
    throw Error('Der Wiederherstellungsschlüssel hat 43 Zeichen. Bitte vollständig einfügen.')
  try {
    decode(key)
  } catch {
    throw Error(
      'Schlüssel prüfen. Kopiere alle 43 Zeichen aus deiner Sicherung, ohne Anführungszeichen.'
    )
  }
  return key
}
const syncContext = (login: Login) => ['passkey-sync-v1', login.org, login.session.uid, login.device!]
export async function localSlot(login: Login) {
  return (
    'ob-vault-key-' +
    (await digest(JSON.stringify(['unlock', login.org, login.session.uid, login.device ?? ''])))
  )
}
export async function syncPasskey(login: Login, key: string, enabled: boolean) {
  const { org, session, device, prf } = login
  if (!device || session.provider || (enabled && !prf))
    throw Error('Passkey unterstützt dieses Gerät nicht.')
  const sk = await signer(key, org, session.uid)
  const wrap = enabled ? await seal(prf!, syncContext(login), key) : null
  const sig = await sk.sign(passkeyWrapText(org, session.uid, device, session.token, wrap))
  await login.call('passkeyWrap', { wrap, sig })
  session.passkeyWrap = wrap ?? undefined
}
async function rememberedKey(login: Login) {
  const { prf, org, session, device } = login
  if (!prf || !device) return ''
  const local = localStorage.getItem(await localSlot(login))
  if (local) {
    try {
      return recoveryKey(await unseal(prf, ['unlock', org, session.uid, device], local))
    } catch {
      /* A damaged local copy must not prevent use of a synchronized passkey. */
    }
  }
  if (session.passkeyWrap) {
    try {
      return recoveryKey(await unseal(prf, syncContext(login), session.passkeyWrap))
    } catch {
      throw Error(
        'Dieser Passkey konnte den Tresor nicht öffnen. Bitte den Wiederherstellungsschlüssel verwenden.'
      )
    }
  }
  if (local) throw Error('Lokale Kopie unlesbar. Bitte den Wiederherstellungsschlüssel eingeben.')
  return ''
}
export async function unlock(login: Login, manual: string, remember: boolean): Promise<Principal> {
  const {
    org,
    session: { uid, owner, proof: expected },
    prf,
    device,
  } = login
  const context = ['unlock', org, uid, device ?? '']
  const key = manual ? recoveryKey(manual) : await rememberedKey(login)
  const { token, verifier } = login.session
  const sk = token && key ? await signer(key, org, uid) : undefined
  const old = key && !verifier ? await proof(key, org) : ''
  if (!key) throw Error('Bitte gib den Wiederherstellungsschlüssel ein.')
  if (
    verifier
      ? sk?.verifier !== verifier
      : (token ? await migrationMac(old, 'session:' + token) : old) !== expected
  )
    throw Error(
      manual
        ? 'Das Format stimmt, aber dieser Schlüssel passt nicht zum angemeldeten Konto.'
        : 'Die gespeicherte Kopie passt nicht zum Konto. Bitte den Schlüssel manuell eingeben.'
    )
  if (sk && !verifier) {
    const value = registration(org, uid, token, 'migration', sk.verifier)
    await login.call('upgrade', {
      verifier: sk.verifier,
      auth: await migrationMac(old, value),
      sig: await sk.sign(value),
    })
  }
  if (prf && remember) localStorage.setItem(await localSlot(login), await seal(prf, context, key))
  return { org, uid, owner, key, author: owner ? sk?.verifier : login.session.author }
}
export function byokStore({ org, uid, key }: Principal, box: string) {
  const context = ['byok-device-v1', org, uid, box]
  const slot = async () => 'ob-byok-' + (await digest(JSON.stringify(context)))
  return {
    async load() {
      const wrapped = localStorage.getItem(await slot())
      return wrapped ? JSON.parse(await unseal(key, context, wrapped)) : undefined
    },
    async save(c?: import('../../../packages/reporting/byok.ts').Connection) {
      const name = await slot()
      if (c) localStorage.setItem(name, await seal(key, context, JSON.stringify(c)))
      else localStorage.removeItem(name)
    },
  }
}
export type Opened = {
  byok?: ReturnType<typeof byokStore>
  billing?: Call
  intake?: Intake
  sequence: () => number
  initial: State
  actor: Actor
  load: () => Promise<State>
  save: (state: State, action: Action) => Promise<State>
  exit: () => void
  lock: () => void
  canRollover?: boolean
  rollover: (s: State) => Promise<void>
  local: boolean
}

const proposalFields = (org: string, r: Omit<Suggestion, 'data'>) => [
  'suggest-v1',
  org,
  r.uid,
  r.box,
  r.generation,
  String(r.seq),
  r.id,
]
export function teamGrants(index: Index) {
  return index.users
    .filter((u) => !u.owner && !u.blocked)
    .map((u) => ({ uid: u.uid, access: 'write' as const }))
}
export function pendingShares(index: Index) {
  if (!index.sharedTeam) return []
  const team = teamGrants(index)
  return index.files.filter(
    (p) =>
      p.grants.length !== team.length ||
      team.some(
        ({ uid }) => !p.grants.some((g) => g.uid === uid && g.access === 'write' && g.certificate)
      )
  )
}

// A head this device cannot prove on its own. Only the person may accept it, for this exact state.
export class Unconfirmed extends Error {
  constructor(
    readonly kind: 'unsigned' | 'gap',
    readonly head: Pointer
  ) {
    super(
      kind === 'unsigned'
        ? 'Stand ohne Signatur. Herkunft prüfen und nur ausdrücklich übernehmen.'
        : 'Versionsnachweis fehlt. Den signierten Stand nur ausdrücklich neu verankern.'
    )
  }
}
const headId = (kind: Unconfirmed['kind'], p: Pointer) => JSON.stringify([kind, p.box, p.seq, p.digest])

export class Vault {
  private objectCache = new Map<string, string>()
  private confirmed = new Set<string>()
  constructor(
    public principal: Principal,
    public call: Call,
    public local = false
  ) {}
  list() {
    return this.call<Index>('index')
  }
  // Explicit legacy path: accept one unsigned or no longer provable head after a warning.
  confirmHead(p: Pointer, kind: Unconfirmed['kind']) {
    if (this.local) throw Error('Nur für Hosting.')
    this.confirmed.add(headId(kind, p))
  }
  async disableMember(uid: string, remove: boolean) {
    if (!this.principal.owner || this.local) throw Error('Nur Inhaber.')
    // Invalidate sessions first. On interruption the same operation can safely resume.
    await this.call('block', { uid })
    const index = await this.list()
    const blocked = new Set(index.users.filter((u) => u.blocked).map((u) => u.uid))
    const affected = index.files.filter((p) => p.grants.some((g) => g.uid === uid))
    // Never start a rotation that cannot finish. Uploaded copies would occupy space for a day.
    if (affected.length) await this.call('rotationReserve', { boxes: affected.map((p) => p.box) })
    for (const p of affected) {
      const keep = p.grants
        .filter((g) => !blocked.has(g.uid))
        .map(({ uid, access }) => ({ uid, access }))
      await this.commit(await this.load(p), p, keep)
    }
    if (remove) await this.call('revoke', { uid })
  }
  private async pin(p: Pointer, update = false, recovery = false, historical = false) {
    const k = 'ob-head-' + this.principal.org + ':' + p.box
    const last = localStorage.getItem(k)
    let prev = !recovery && last ? (JSON.parse(last) as { seq: number; digest: string }) : undefined
    const author = this.principal.author
    async function verify(key: string, sig: string, value: string) {
      return crypto.subtle.verify(
        'Ed25519',
        await crypto.subtle.importKey('raw', decode(key), 'Ed25519', false, ['verify']),
        decode(sig),
        new TextEncoder().encode(value)
      )
    }
    async function verifyLink(org: string, h: Link) {
      const w = h.writer
      if (!author || !h.signature) throw Error('Signatur fehlt oder ist ungültig.')
      if (
        w &&
        (!h.policy ||
          !w.certificate ||
          !(await verify(
            author,
            w.certificate,
            authorizationText(org, h, h.policy, w.uid, w.verifier)
          )))
      )
        throw Error('Schreibfreigabe ungültig.')
      if (!(await verify(w ? w.verifier : author, h.signature, message(org, h))))
        throw Error('Signatur fehlt oder ist ungültig.')
    }
    const { org, owner } = this.principal
    const pinned = last
      ? (JSON.parse(last) as { seq: number; digest: string; signed?: boolean })
      : undefined
    const unsigned = !p.signature && !p.policy && !p.writer
    if (!this.local && (!unsigned || pinned?.signed)) {
      await verifyLink(org, p)
      if (owner && !historical && (await digest(policyText(p.grants))) !== p.policy)
        throw Error('Freigaben weichen ab.')
    } else if (
      !this.local &&
      !recovery &&
      !(pinned && pinned.seq === p.seq && pinned.digest === p.digest) &&
      !this.confirmed.has(headId('unsigned', p))
    )
      // Without a signature a server could replay any older state to a new device.
      throw new Unconfirmed('unsigned', p)
    if (recovery) return
    // Re-anchoring never moves backwards and requires a verified signature or an accepted legacy head.
    if (
      !this.local &&
      (!prev || p.seq > prev.seq) &&
      this.confirmed.has(headId(unsigned ? 'unsigned' : 'gap', p))
    )
      prev = undefined
    if (prev && p.seq - prev.seq > 129) {
      if (this.local || unsigned) throw Error('Versionsnachweis fehlt.')
      throw new Unconfirmed('gap', p)
    }
    while (prev && prev.seq + 1 < p.seq) {
      const version: number = prev.seq + 1
      if (this.local) {
        const file = await this.call<Snapshot>('read', { box: p.box, version })
        if (file.seq !== version || file.box !== p.box) throw Error('Versionsnachweis fehlt.')
        await readSnapshot(this.principal, file, [])
        const link = await pointer(file, [])
        checkHistory(prev, link)
        prev = link
      } else {
        const link = p.history?.find((h) => h.seq === version)
        if (!link && !unsigned) throw new Unconfirmed('gap', p)
        if (!link || link.box !== p.box) throw Error('Versionsnachweis fehlt.')
        await verifyLink(org, link)
        checkHistory(prev, { ...link, grants: [] })
        prev = link
      }
    }
    checkHistory(prev, p)
    if (localStorage.getItem(k) !== last) throw Error('Stand geändert. Erneut öffnen.')
    if (update)
      localStorage.setItem(
        k,
        JSON.stringify({
          seq: p.seq,
          digest: p.digest,
          generation: p.generation,
          policy: p.policy,
          signed: !!p.signature,
        })
      )
  }
  async describe(p: Pointer) {
    const f = await this.fetchSnapshot(p)
    const result = await describeSnapshot(this.principal, f, p.grants)
    await this.pin(p, true)
    return result
  }
  private async fetchSnapshot(p: Pointer, version?: number) {
    const f = await this.call<Snapshot>('read', { box: p.box, version })
    if (f.box !== p.box || f.seq !== (version ?? p.seq))
      throw Error('Stand geändert. Bitte neu öffnen.')
    const actual = await pointer(f, p.grants)
    if (version === undefined || version === p.seq) {
      if (actual.digest !== p.digest || actual.generation !== p.generation || actual.prior !== p.prior)
        throw Error('Abweichender Datenstand.')
      await this.pin(p, false, version !== undefined)
    } else {
      await this.pin(p)
      if (!this.local) {
        const link = p.history?.find((h) => h.seq === version)
        if (link) {
          if (
            !link.signature ||
            link.box !== p.box ||
            link.digest !== actual.digest ||
            link.generation !== actual.generation ||
            link.prior !== actual.prior
          )
            throw Error('Versionsnachweis weicht ab.')
          await this.pin({ ...link, grants: [] }, false, true, true)
        } else if (p.history?.some((h) => h.seq < version)) throw Error('Versionsnachweis fehlt.')
      }
    }
    return f
  }
  async load(p: Pointer, version?: number) {
    const f = await this.fetchSnapshot(p, version)
    const batch = new Map<string, string>()
    const get = async (ref: string) => {
      if (!batch.has(ref)) {
        const start = f.refs?.indexOf(ref) ?? -1
        if (start < 0) throw Error('Belegverweis prüfen.')
        const refs = f.refs!.slice(start, start + 64)
        const { data } = await this.call<{ data: string[] }>('readObjects', {
          box: f.box,
          version: f.seq,
          refs,
        })
        if (!data.length || data.length > refs.length) throw Error('Unvollständige Belegantwort.')
        batch.clear()
        data.forEach((value, i) => batch.set(refs[i], value))
      }
      return batch.get(ref)!
    }
    const state = await readSnapshot(
      this.principal,
      f,
      p.grants,
      this.local
        ? undefined
        : {
            cache: this.objectCache,
            get,
          }
    )
    if (version === undefined) await this.pin(p, true)
    return state
  }
  async proposal(row: Suggestion) {
    const { org, key, owner } = this.principal
    if (!owner) throw Error('Nur Inhaber.')
    const secret = await memberKey(key, org, row.uid)
    return parseAction.parse(JSON.parse(await unseal(secret, proposalFields(org, row), row.data)))
  }
  async accept(row: Suggestion, p: Pointer) {
    if (
      row.box !== p.box ||
      row.generation !== p.generation ||
      !p.grants.some((g) => g.uid === row.uid && g.access === 'draft')
    )
      throw Error('Freigabe prüfen.')
    const next = change(await this.load(p), await this.proposal(row), {
      name: 'Konto ' + row.uid.slice(0, 8),
      tenant: p.box,
      role: 'draft',
    })
    return this.commit(next, p, undefined, undefined, row.id)
  }
  async commit(
    s: State,
    prev?: Pointer,
    members?: Omit<Grant, 'wrap'>[],
    source?: Pointer,
    consume?: string
  ) {
    const { org, key, uid, owner } = this.principal
    const grant = prev?.grants.find((g) => g.uid === uid && g.access === 'write')
    if (!owner && (!prev?.policy || !grant?.certificate || members || source || consume || this.local))
      throw Error('Keine Schreibfreigabe.')
    if (!prev && !this.local && owner && !members) {
      const index = await this.list()
      if (pendingShares(index).length)
        throw Error('Bitte zuerst unter „Meine Firmen“ den Teamzugriff prüfen.')
      if (index.sharedTeam) members = teamGrants(index)
    }
    if (prev) await this.pin(prev)
    const cache = new Map(this.objectCache)
    let size = 0
    const pending: string[] = [],
      expected: string[] = []
    const flush = async () => {
      if (!pending.length) return
      const { ids } = await this.call<{ ids: string[] }>('uploadObjects', {
        items: pending,
        box: owner ? undefined : prev?.box,
      })
      if (ids.length !== expected.length || ids.some((ref, i) => ref !== expected[i]))
        throw Error('Belegspeicherung nicht bestätigt.')
      size = pending.length = expected.length = 0
    }
    const put = async (data: string) => {
      if (pending.length >= 64 || size + data.length > 14000000) await flush()
      const id = await digest(data)
      size += data.length
      pending.push(data)
      expected.push(id)
      return id
    }
    const f = await snapshot(
      this.principal,
      s,
      prev,
      !!members,
      undefined,
      this.local
        ? undefined
        : {
            cache,
            put,
          }
    )
    if (!this.local && f.data.length > 24000000)
      throw Error('Arbeitsstand zu groß für das Hosting. Die lokale Kopie bleibt erhalten.')
    await flush()
    const access = members ? await grants(this.principal, f, members) : undefined
    const next = await pointer(f, access ?? prev?.grants ?? [])
    if (!this.local) {
      const sk = await signer(key, org, uid)
      // A member sees only their own wrapped key. Preserve the signed policy for the whole team.
      next.policy = owner ? await digest(policyText(next.grants)) : prev!.policy
      if (!owner) next.writer = { uid, verifier: sk.verifier, certificate: grant!.certificate! }
      next.signature = await sk.sign(message(org, next))
    }
    const result = await this.call<{ digest: string }>('write', {
      snapshot: f,
      consume,
      grants: access,
      sig: next.signature,
      source: source ? { box: source.box, seq: source.seq, digest: source.digest } : undefined,
    })
    if (result.digest !== next.digest) throw Error('Speicherung nicht bestätigt.')
    await this.pin(next, true)
    this.objectCache = cache
    return next
  }
  async open(p: Pointer, exit: () => void, lock: () => void): Promise<Opened> {
    const { uid, owner } = this.principal
    const role = (row: Pointer) => {
      const access = row.grants.find((g) => g.uid === uid)?.access
      // The financial role covers all business actions. Vault administration uses principal.owner.
      return owner || access === 'write' ? 'owner' : access === 'draft' ? 'draft' : 'read'
    }
    const actor: Actor = { tenant: p.box, name: 'Konto ' + uid.slice(0, 8), role: role(p) }
    let head = p
    const initial = await this.load(head)
    let loaded = initial
    return {
      actor,
      initial,
      exit,
      lock,
      local: this.local,
      canRollover: owner,
      byok: byokStore(this.principal, p.box),
      billing:
        owner && !this.local && typeof location !== 'undefined' && location.protocol !== 'obdesktop:'
          ? this.call
          : undefined,
      intake: !this.local && owner ? intake(this.principal, p.box, this.call) : undefined,
      sequence: () => head.seq,
      load: async () => {
        const next = (await this.list()).files.find((f) => f.box === p.box)
        if (!next || role(next) !== actor.role) throw Error('Rechte geändert. Bitte neu anmelden.')
        const current = await this.load(next)
        loaded = current
        head = next
        return current
      },
      save: async (state, action) => {
        if (state !== loaded) throw Error('Stand geändert. Bitte neu öffnen.')
        const next = change(state, action, actor)
        if (actor.role === 'draft') {
          const row = {
            box: head.box,
            seq: head.seq,
            generation: head.generation,
            id: crypto.randomUUID(),
            uid,
          }
          const data = await seal(
            this.principal.key,
            proposalFields(this.principal.org, row),
            JSON.stringify(action)
          )
          if (data.length > 150000) throw Error('Vorschlag zu groß. Bitte aufteilen.')
          await this.call('suggest', {
            box: row.box,
            seq: row.seq,
            generation: row.generation,
            id: row.id,
            data,
          })
          return loaded
        }
        head = await this.commit(next, head)
        loaded = next
        return next
      },
      rollover: async (state) => {
        await this.commit(state, undefined, undefined, head)
        exit()
      },
    }
  }
}
