import { createRequire } from 'node:module'
import { it, expect, vi } from 'vitest'

const { policy } = createRequire(import.meta.url)('../apps/desktop/vault.cjs') as {
  policy: (packaged: boolean) => {
    csp: string
    meta: string
    allowed: (url: string, method: string) => boolean
  }
}
const tenant = 'k-' + 'a'.repeat(32)
it('erlaubt der gepackten Desktop-App kein unverschlüsseltes Loopback-Hosting', async () => {
  const packaged = policy(true),
    dev = policy(false)
  const loopback = 'http://' + tenant + '.localhost:13338/_vault'
  const hosted = 'https://' + tenant + '.kunden.openbilanz.de/_vault'
  expect(packaged.allowed(loopback, 'POST')).toBe(false)
  expect(packaged.csp).not.toContain('localhost')
  expect(packaged.meta).not.toContain('data-loopback')
  expect(packaged.allowed(hosted, 'POST')).toBe(true)
  expect(packaged.allowed(hosted, 'GET')).toBe(false)
  expect(packaged.allowed(hosted + '?x', 'POST')).toBe(false)
  expect(dev.allowed(loopback, 'POST')).toBe(true)
  expect(dev.csp).toContain('http://*.localhost:13338')
  vi.stubGlobal('location', { protocol: 'obdesktop:' })
  vi.stubGlobal('document', { querySelector: () => null })
  try {
    const { desktopHost } = await import('../apps/web/vault/login.tsx')
    expect(desktopHost(tenant + '.localhost:13338')).toBe(false)
    expect(desktopHost(tenant + '.kunden.openbilanz.de')).toBe(true)
    expect(desktopHost(tenant + '.localhost:13338', true)).toBe(true)
    expect(desktopHost('evil.example')).toBe(false)
  } finally {
    vi.unstubAllGlobals()
  }
})
