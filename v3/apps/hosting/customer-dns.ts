import { Resolver } from 'node:dns/promises'
import ipaddr from 'ipaddr.js'
import { isIP } from 'node:net'
import { requireThat } from './access.ts'
import type { Storage } from './storage.ts'
const resolver = new Resolver({ timeout: 2000, tries: 1 })
export function suffix(domain: string) {
  const label = domain.split('.')[0]
  if (!/^k-(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4})$/.test(label)) return ''
  return label.slice(2).replace('-', '').slice(-12)
}
export function availableDomain(db: Storage, domain: string) {
  const tail = suffix(domain)
  return !!tail && parseInt(tail, 16) >= 256 && !db.domains().some((name) => suffix(name) === tail)
}
export function records(
  domain: string,
  ipv4 = process.env.OB_PUBLIC_IPV4,
  prefix = process.env.OB_CUSTOMER_IPV6
) {
  const tail = suffix(domain)
  if (!tail || !ipv4 || isIP(ipv4) !== 4 || !prefix || !/^([a-f0-9]{1,4}:){5}$/.test(prefix)) return
  return { ipv4, ipv6: prefix + tail.match(/.{4}/g)!.join(':'), domain }
}
export async function inspectDNS(db: Storage, domain: string) {
  const expected = records(domain)
  requireThat(expected && db.get(domain), 404)
  const same = async (target: string, query: Promise<string[]>) => {
    try {
      const rows = await query
      return rows.length === 1 && ipaddr.parse(rows[0]).toString() === ipaddr.parse(target).toString()
    } catch {
      return false
    }
  }
  const [a, aaaa] = await Promise.all([
    same(expected.ipv4, resolver.resolve4(domain + '.')),
    same(expected.ipv6, resolver.resolve6(domain + '.')),
  ])
  return { a, aaaa }
}
