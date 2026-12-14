import { hostname, type DynamicDNS } from './dyndns.ts'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'
import { z } from 'zod'
import { requireThat } from './access.ts'
import type { Org } from './storage.ts'

// Only accept literal addresses. Neither DNS names, zone IDs nor forwarded lists
// are valid client identities. IPv4-mapped socket addresses are normalized once.
export function address(value: unknown) {
  requireThat(typeof value === 'string' && !value.includes('%') && isIP(value))
  return ipaddr.process(value).toString()
}
function network(input: string) {
  const [host, prefix] = input.split('/')
  if (input.split('/').length > 2 || !isIP(host) || host.includes('%')) return
  const ip = ipaddr.parse(host)
  const bits = ip instanceof ipaddr.IPv4 ? 32 : 128
  if (ip instanceof ipaddr.IPv6 && ip.isIPv4MappedAddress()) return
  if (prefix === undefined) return ip.toString()
  if (!/^[1-9][0-9]{0,2}$/.test(prefix) || Number(prefix) > bits) return
  const base =
    ip instanceof ipaddr.IPv4
      ? ipaddr.IPv4.networkAddressFromCIDR(input)
      : ipaddr.IPv6.networkAddressFromCIDR(input)
  if (base.toString() !== ip.toString()) return
  return ip.toString() + (Number(prefix) === bits ? '' : '/' + prefix)
}
export const networks = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(253)
      .transform((s, ctx) => {
        const rule = network(s) ?? hostname(s)
        if (!rule) {
          ctx.addIssue({ code: 'custom', message: 'IP oder Netzadresse prüfen' })
          return z.NEVER
        }
        return rule
      })
  )
  .min(1)
  .max(32)
  .transform((values) => [...new Set(values)])
  .refine((values) => values.filter((v) => hostname(v)).length <= 4)
export function matches(ip: string, rules: string[]) {
  const parsed = ipaddr.parse(address(ip))
  return rules.some((rule) => {
    if (hostname(rule)) return false
    const [host, prefix] = rule.split('/')
    const target = ipaddr.parse(host)
    return (
      parsed.kind() === target.kind() &&
      (prefix ? parsed.match(target, Number(prefix)) : parsed.toString() === target.toString())
    )
  })
}

export type Edge = { portal: string; adminIP: string; proxyIP: string }
export function edgeConfig(portal?: string, adminIP?: string, proxyIP?: string): Edge {
  requireThat(portal && /^(?:[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.)+[a-z]{2,24}$/.test(portal))
  return { portal, adminIP: address(adminIP), proxyIP: address(proxyIP) }
}
export function clientIP(edge: Edge | undefined, peer: string, header: unknown) {
  if (!edge) return address(peer)
  requireThat(address(peer) === edge.proxyIP)
  return address(header)
}
export async function enforce(org: Org, ip: string, dns: DynamicDNS, edge?: Edge) {
  if (edge && org.domain === edge.portal) return requireThat(ip === edge.adminIP)
  if (edge || org.network) {
    const rules = networks.safeParse(org.network?.rules)
    requireThat(rules.success && (matches(ip, rules.data) || (await dns.allows(ip, rules.data))))
  }
}

export async function changeRules(org: Org, ip: string, args: unknown, dns: DynamicDNS) {
  const { revision, rules } = z
    .strictObject({
      revision: z.number().int().nonnegative(),
      rules: networks,
    })
    .parse(args)
  requireThat(revision === (org.network?.revision ?? 0), 409)
  requireThat(matches(ip, rules) || (await dns.allows(ip, rules)), 422)
  org.network = { revision: revision + 1, rules }
}
