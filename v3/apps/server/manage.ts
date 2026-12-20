import { nextYear, openingPlan } from '../../packages/accounting/rollover.ts'
import { importSource } from './import-source.ts'
import { checkDatabaseTarget } from './config.ts'
import { writeFile } from 'node:fs/promises'
import { database } from '../../packages/database/server.ts'
import { preview, comparison } from '../../packages/database/migration.ts'
import { empty, key, check, profile } from '../../packages/core/schema.ts'
import { demo } from '../../packages/core/demo.ts'
process.umask(0o077)
const [cmd, tenantInput, arg, option, profileInput] = process.argv.slice(2)
if (process.argv.slice(2).some((value) => /^--(?:config|set)(?:=|$)/.test(value)))
  throw Error('Serveroptionen gelten nicht für manage. OB_DB oder DATABASE_URL ausdrücklich setzen.')
const tenant = key.parse(tenantInput)
if (cmd !== 'inspect') checkDatabaseTarget(process.env, process.cwd())
if (cmd === 'inspect' || cmd === 'restore') {
  const candidates = await preview(await importSource(arg), process.env.OB_PASSWORD, 'last')
  const states = candidates.map((c, index) => {
    if (c.blocked) {
      console.warn('Index', index, c.title)
      return null
    }
    if (c.issues.length) {
      console.warn('Index', index, c.title, '– Ersatzdaten in der Browser-Vorschau prüfen')
      console.table(c.issues)
      return null
    }
    return c.prepare()
  })
  console.table(
    states.map((s, index) =>
      s === null
        ? { index, blocked: true }
        : {
            index,
            company: s.company,
            year: s.year,
            rows: candidates[index].archive ? candidates[index].title : s.entries.length,
            ...comparison(s),
          }
    )
  )
  if (cmd === 'inspect') process.exit(0)
  const selected = states[Number(option)]
  check(selected, 'Gültigen, ungeblockten Index aus inspect angeben')
  const db = await database()
  try {
    await db.save(tenant, null, selected)
  } finally {
    await db.close()
  }
} else {
  const db = await database()
  try {
    switch (cmd) {
      case 'rollover': {
        const s = await db.read(tenant)
        check(s, 'Mandant fehlt')
        const plan = openingPlan(s)
        console.table(plan.rows)
        console.log(
          'Folgejahr',
          plan.year,
          'Revision',
          s.revision,
          'Hinweise',
          plan.warnings,
          'Fehler',
          plan.issues
        )
        if (arg) {
          check(String(s.revision) === option, 'Aktuelle Revision aus Vorschau angeben')
          await db.save(key.parse(arg), null, nextYear(s, 'Administration'), {
            tenant,
            revision: s.revision,
          })
        }
        break
      }
      case 'create':
        await db.save(
          tenant,
          null,
          empty(arg, Number(option), profile.parse(profileInput ?? 'capital'))
        )
        break
      case 'demo':
        await db.save(tenant, null, demo())
        break
      case 'rescue': {
        const raw = await db.rescue(tenant)
        check(raw !== null, 'Mandant fehlt')
        await writeFile(arg, raw, { flag: 'wx', mode: 0o600 })
        console.warn(
          'Ungeprüfte Klartextkopie. Vertraulich aufbewahren und vor Wiederherstellung prüfen.'
        )
        break
      }
      case 'backup': {
        const s = await db.read(tenant)
        check(s, 'Mandant fehlt')
        await writeFile(arg, JSON.stringify(s), { flag: 'wx', mode: 0o600 })
        break
      }
      default:
        throw Error('create | demo | inspect | restore | backup | rescue | rollover')
    }
  } finally {
    await db.close()
  }
}
