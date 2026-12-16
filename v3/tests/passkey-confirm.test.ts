import { randomBytes } from 'node:crypto'
import { it, expect, vi } from 'vitest'
import { Storage, organization } from '../apps/hosting/storage.ts'
import { hosting } from '../apps/hosting/server.ts'

// The ceremony itself is covered by the browser test. Here only the binding to session and account counts.
vi.mock('@simplewebauthn/server', () => ({
  generateAuthenticationOptions: async () => ({ challenge: 'challenge-' + Math.random() }),
  generateRegistrationOptions: async () => ({ challenge: 'registration' }),
  verifyRegistrationResponse: async () => ({ verified: false }),
  verifyAuthenticationResponse: async ({ response }: { response: { response: { ok?: boolean } } }) => ({
    verified: response.response.ok === true,
    authenticationInfo: { userVerified: true, newCounter: 1 },
  }),
}))
const edge = { portal: 'portal.example', adminIP: '192.0.2.3', proxyIP: '127.0.0.1' }
const plan = { status: 'active', paidThrough: '', cents: 1000 } as const
it('verlangt für weitere Passkeys und das Entfernen eine frische Passkey-Bestätigung', async () => {
  const db = new Storage(':memory:', randomBytes(32))
  const { org } = organization('k-' + 'c'.repeat(32) + '.kunden.example', plan)
  const other = organization('k-' + 'd'.repeat(32) + '.kunden.example', plan).org
  for (const [entry, ids] of [
    [org, ['phone', 'tablet']],
    [other, ['foreign']],
  ] as const) {
    entry.network = { rules: ['192.0.2.10'], revision: 1 }
    entry.users[0].credentials = ids.map((id) => ({ id, key: 'a2V5', counter: 0, created: 1 }))
    db.save(entry)
  }
  const app = await hosting({ db, host: 'kunden.example', edge })
  const host = org.domain
  const post = async (op: string, args: object = {}, token?: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/_vault',
      headers: {
        host,
        origin: 'https://' + host,
        'x-openbilanz-ip': '192.0.2.10',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      payload: { op, args },
    })
    return { status: res.statusCode, body: res.json() }
  }
  const assertion = async (id: string, ok = true) => ({
    flow: (await post('begin')).body.flow as string,
    response: { id, type: 'public-key', rawId: id, response: { ok }, clientExtensionResults: {} },
  })
  const credentials = () => db.get(host)!.users[0].credentials.map((c) => c.id)
  try {
    const login = await assertion('phone')
    const { token } = (await post('finish', login)).body as { token: string }
    expect(token).toMatch(/^[\w-]{43}$/)
    // Attack: a copied bearer token alone.
    expect((await post('extra', {}, token)).status).toBe(400)
    expect((await post('forget', { id: 'tablet' }, token)).status).toBe(400)
    expect(
      (await post('forget', { id: 'tablet', confirm: await assertion('phone', false) }, token)).status
    ).toBe(403)
    expect(
      (await post('forget', { id: 'tablet', confirm: await assertion('foreign') }, token)).status
    ).toBe(403)
    expect((await post('extra', { confirm: login }, token)).status).toBe(403)
    expect(credentials()).toEqual(['phone', 'tablet'])
    expect(db.get(host)!.users[0].invite?.extra).toBeUndefined()
    const fresh = await post('extra', { confirm: await assertion('tablet') }, token)
    expect(fresh.status).toBe(200)
    expect(fresh.body.code).toMatch(/^[\w-]{43}$/)
    expect(db.get(host)!.users[0].invite?.extra).toBe(true)
    const confirm = await assertion('phone')
    expect((await post('forget', { id: 'tablet', confirm }, token)).status).toBe(200)
    expect(credentials()).toEqual(['phone'])
    expect((await post('index', {}, token)).status).toBe(401)
  } finally {
    await app.close()
    db.close()
  }
})
