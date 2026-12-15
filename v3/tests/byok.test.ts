import { it, expect, vi } from 'vitest'
import { byokStore } from '../apps/web/vault/client.ts'
import { randomKey } from '../packages/vault/crypto.ts'
import { explainDirect, providers, workerPolicy, type Provider } from '../packages/reporting/byok.ts'

const c = { provider: 'openai' as const, model: 'test-model', token: 'example-secret-token' }
const summary = {
  title: 'Umsatz',
  scope: '2026-01',
  facts: [{ label: 'Umsatz', unit: 'EUR-Cent', value: 3400 }],
}
it('trennt optionale Gerätespeicherung nach Konto und Tresor und verschlüsselt den Schlüssel', async () => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    setItem: (k: string, v: string) => data.set(k, v),
    getItem: (k: string) => data.get(k),
    removeItem: (k: string) => data.delete(k),
  })
  try {
    const p = { owner: true, key: randomKey(), uid: 'a', org: 'example.org' }
    const a = byokStore(p, 'first')
    await a.save(c)
    expect(await a.load()).toEqual(c)
    expect(JSON.stringify([...data])).not.toContain(c.token)
    expect(await byokStore({ ...p, uid: 'b' }, 'first').load()).toBeUndefined()
    expect(await byokStore(p, 'second').load()).toBeUndefined()
    await expect(byokStore({ ...p, key: randomKey() }, 'first').load()).rejects.toThrow()
    await a.save()
    expect(data.size).toBe(0)
  } finally {
    vi.unstubAllGlobals()
  }
})
it('übergibt nur die erlaubten Kennzahlen an das gewählte Ziel', async () => {
  for (const provider of Object.keys(providers) as Provider[]) {
    const report = {
      ...summary,
      question: 'vertraulich',
      rows: ['private Firma'],
      facts: [{ ...summary.facts[0], text: 'Beleg' }],
    }
    const out = await explainDirect({ ...c, provider }, report, async (url, options) => {
      expect(url).toBe(providers[provider].url)
      expect(workerPolicy).toContain(String(url))
      expect(options).toMatchObject({
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
      })
      expect(String(options!.body)).not.toMatch(/vertraulich|private Firma|Beleg|example-secret/)
      const body = JSON.parse(String(options!.body))
      expect(JSON.parse(body.messages.at(-1).content)).toEqual(summary)
      expect(
        new Headers(options?.headers).get(provider === 'claude' ? 'x-api-key' : 'Authorization')
      ).toContain(c.token)
      return Response.json(
        provider === 'claude'
          ? { content: [{ text: 'Antwort' }] }
          : { choices: [{ message: { content: 'Antwort' } }] }
      )
    })
    expect(out).toBe('Antwort')
  }
  const send = vi.fn()
  await expect(explainDirect({ ...c, provider: 'other' as Provider }, summary, send)).rejects.toThrow()
  expect(send).not.toHaveBeenCalled()
  await expect(
    explainDirect(c, summary, async () => new Response('secret', { status: 401 }))
  ).rejects.toThrow(/^401$/)
})
