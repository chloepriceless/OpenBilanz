import { Resolver } from 'node:dns/promises'
import { z } from 'zod'
import { hostname } from './dyndns.ts'
import { requireThat } from './access.ts'
import { token, type Org, type Storage } from './storage.ts'

export type Alias = { name: string; challenge: string; active: boolean }
type Records = Pick<Resolver, 'resolveCname' | 'resolveTxt'>
const resolver = new Resolver({ timeout: 2000, tries: 1 })

export function aliasName(raw: string, host: string, admin: string) {
  const name = hostname(raw.trim())
  requireThat(
    name &&
      name.length <= 239 &&
      name.split('.').length >= 3 &&
      ![host, admin, 'openbilanz.de'].some((root) => name === root || name.endsWith('.' + root)),
    400
  )
  return name
}
export function requestedAlias(org: Org, input: unknown, host: string, admin: string) {
  const { name } = z.strictObject({ name: z.string().max(239) }).parse(input)
  requireThat(!org.alias, 409)
  return { name: aliasName(name, host, admin), challenge: token(), active: false }
}
export async function confirmed(alias: Alias, domain: string, dns: Records = resolver) {
  try {
    const [names, proof] = await Promise.all([
      dns.resolveCname(alias.name + '.'),
      dns.resolveTxt('_openbilanz.' + alias.name + '.'),
    ])
    return (
      names.length === 1 &&
      names[0].toLowerCase().replace(/\.$/, '') === domain &&
      proof.length === 1 &&
      proof[0].join('') === 'openbilanz=' + alias.challenge
    )
  } catch {
    return false
  }
}
export function activateAlias(db: Storage, org: Org, challenge: string) {
  requireThat(org.alias?.challenge === challenge, 409)
  for (const name of db.domains()) {
    const existing = db.get(name)?.alias
    requireThat(name === org.domain || !(existing?.active && existing.name === org.alias.name), 409)
  }
  org.alias.active = true
  db.save(org)
}
