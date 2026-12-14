import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'
import {
  checkHistory,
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
import type { Call, Grant, Identity, Index, Pointer, Snapshot } from '../../../packages/vault/types.ts'
import type { State, Action } from '../../../packages/core/schema.ts'
import { change } from '../../../packages/core/index.ts'
import type { Actor } from '../../../packages/permissions/index.ts'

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
  newOwner: boolean
  provider: boolean
}
export function begin(code: string) {
  return endpoint(location.origin)<Flow>('begin', { code })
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
  const prf = out && encode(new Uint8Array(out))
  const response = {
    type: result.type,
    id: result.id,
    rawId: result.rawId,
    response: result.response,
    clientExtensionResults: {},
  }
  return { response, flow: start.flow, prf }
}
export type Login = { org: string; session: Identity; call: Call; prf?: string; device?: string }
export async function signIn(reg?: Flow, key?: string): Promise<Login> {
  const { flow, response, prf } = await authenticate(reg)
  const org = location.hostname
  const session = await endpoint(location.origin)<Identity>('finish', {
    flow,
    response,
    proof: key ? await proof(key, org) : undefined,
  })
  return { org, session, call: endpoint(location.origin, session.token), device: response.id, prf }
}
export async function unlock(login: Login, manual: string, remember: boolean): Promise<Principal> {
  const {
    org,
    session: { uid, owner, proof: expected },
    prf,
    device,
  } = login
  const context = ['unlock', org, uid, device ?? '']
  const slot = 'ob-vault-key-' + (await digest(JSON.stringify(context)))
  const wrapped = localStorage.getItem(slot)
  const key = manual || (wrapped && prf ? await unseal(prf, context, wrapped) : '')
  if (!key || (await proof(key, org)) !== expected)
    throw Error('Wiederherstellungsschlüssel erforderlich. Bitte die 43 Zeichen prüfen.')
  if (prf && remember) localStorage.setItem(slot, await seal(prf, context, key))
  return { org, uid, owner, key }
}
export type Opened = {
  sequence: () => number
  initial: State
  actor: Actor
  load: () => Promise<State>
  save: (state: State, action: Action) => Promise<State>
  exit: () => void
  lock: () => void
  rollover: (s: State) => Promise<void>
  local: boolean
}

export class Vault {
  constructor(
    public principal: Principal,
    public call: Call,
    public local = false
  ) {}
  list() {
    return this.call<Index>('index')
  }
  private pin(p: Pointer, update = false) {
    const k = 'ob-head-' + this.principal.org + ':' + p.box
    const last = localStorage.getItem(k)
    checkHistory(last ? JSON.parse(last) : undefined, p)
    if (update) localStorage.setItem(k, JSON.stringify({ seq: p.seq, digest: p.digest }))
  }
  async load(p: Pointer, version?: number) {
    const f = await this.call<Snapshot>('read', { box: p.box, version })
    if (f.box !== p.box || f.seq !== (version ?? p.seq))
      throw Error('Stand geändert. Bitte neu öffnen.')
    const actual = await pointer(f, p.grants)
    if (version === undefined) {
      if (actual.digest !== p.digest || actual.generation !== p.generation || actual.prior !== p.prior)
        throw Error('Abweichender Datenstand.')
      this.pin(actual)
    }
    const state = await readSnapshot(this.principal, f, p.grants)
    if (version === undefined) this.pin(actual, true)
    return state
  }
  async commit(s: State, prev?: Pointer, members?: Omit<Grant, 'wrap'>[]) {
    if (prev) this.pin(prev)
    const f = await snapshot(this.principal, s, prev, !!members)
    const access = members ? await grants(this.principal, f, members) : undefined
    const next = await pointer(f, access ?? prev?.grants ?? [])
    const result = await this.call<{ digest: string }>('write', { snapshot: f, grants: access })
    if (result.digest !== next.digest) throw Error('Speicherung nicht bestätigt.')
    this.pin(next, true)
    return next
  }
  async open(p: Pointer, exit: () => void, lock: () => void): Promise<Opened> {
    const { uid, owner } = this.principal
    const role = (row: Pointer) =>
      owner ? 'owner' : row.grants.find((g) => g.uid === uid)?.access === 'write' ? 'approve' : 'read'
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
        head = await this.commit(next, head)
        loaded = next
        return next
      },
      rollover: async (state) => {
        await this.commit(state)
        exit()
      },
    }
  }
}
