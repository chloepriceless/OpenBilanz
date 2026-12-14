import { Resolver } from 'node:dns/promises'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'

export function hostname(input: string) {
  const name = input.toLowerCase()
  if (
    name.length > 253 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(name) ||
    /\.(?:arpa|local|localhost|internal|onion|invalid|test|example|home|lan)$/.test(name)
  )
    return
  return name
}
type Answer = { address: string; ttl: number }
type Lookup = (name: string, family: 4 | 6) => Promise<Answer[]>
type Cached = { until: number; pending: Promise<string | undefined> }

// Resolve only literal DNS A/AAAA records. Never fetch the URL or follow HTTP redirects.
const resolver = new Resolver({ timeout: 1800, tries: 1 })
const lookup: Lookup = (name, family) =>
  family === 4
    ? resolver.resolve4(name + '.', { ttl: true })
    : resolver.resolve6(name + '.', { ttl: true })

export class DynamicDNS {
  private cache = new Map<string, Cached>()
  constructor(
    private query: Lookup = lookup,
    private now: () => number = Date.now
  ) {}
  private async current(name: string, family: 4 | 6) {
    const key = family + ' ' + name
    const saved = this.cache.get(key)
    if (saved && saved.until > this.now()) return saved.pending
    if (this.cache.size >= 2048) {
      for (const [k, row] of this.cache) if (row.until <= this.now()) this.cache.delete(k)
      if (this.cache.size >= 2048) return
    }
    const row: Cached = { until: Infinity, pending: Promise.resolve(undefined) }
    this.cache.set(key, row)
    row.pending = Promise.resolve().then(async () => {
      let seconds = 10
      try {
        const records = await this.query(name, family)
        if (records.length !== 1) return
        const { address, ttl } = records[0]
        if (isIP(address) !== family || !Number.isSafeInteger(ttl) || ttl < 0) return
        const parsed = ipaddr.parse(address)
        if (parsed.range() !== 'unicast') return
        seconds = Math.min(ttl, 60)
        return parsed.toString()
      } catch {
        return
      } finally {
        row.until = this.now() + seconds * 1000
      }
    })
    return row.pending
  }
  async allows(ip: string, rules: string[]) {
    const family = isIP(ip)
    if (family !== 4 && family !== 6) return false
    const names = rules.filter((r) => hostname(r) === r)
    if (!names.length || names.length > 4) return false
    const values = await Promise.all(names.map((n) => this.current(n, family)))
    return values.includes(ipaddr.parse(ip).toString())
  }
}
