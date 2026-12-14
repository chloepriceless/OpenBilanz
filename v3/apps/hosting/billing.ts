import type { Storage, Org } from './storage.ts'
export function accrue(org: Org, now = new Date()) {
  const month = now.toISOString().slice(0, 7)
  if (
    org.plan.status !== 'active' ||
    !org.plan.cents ||
    !org.users[0]?.credentials.length ||
    org.plan.paidThrough >= month + '-01' ||
    (org.charges ?? []).some((c) => c.month === month)
  )
    return false
  ;(org.charges ??= []).push({ month, cents: org.plan.cents })
  return true
}
export function monthly(db: Storage, admin: string) {
  return db.atomic(() => {
    let count = 0
    for (const name of db.domains()) {
      if (name === admin) continue
      const org = db.get(name)!
      if (accrue(org)) {
        db.save(org)
        count++
      }
    }
    return count
  })
}
