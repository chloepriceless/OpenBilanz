import { readFile, writeFile } from 'node:fs/promises'
import { database } from '../../packages/database/server.ts'
import { inspect, comparison } from '../../packages/database/migration.ts'
import { empty, key, check } from '../../packages/core/schema.ts'
import { demo } from '../../packages/core/demo.ts'
process.umask(0o077)
const [cmd, tenantInput, arg, option] = process.argv.slice(2)
const tenant = key.parse(tenantInput)
if (cmd === 'inspect' || cmd === 'restore') {
  const states = await inspect(await readFile(arg), process.env.OB_PASSWORD)
  console.table(
    states.map((s, index) => ({
      index,
      company: s.company,
      year: s.year,
      rows: s.entries.length,
      ...comparison(s),
    }))
  )
  if (cmd === 'inspect') process.exit(0)
  check(option !== undefined && states[Number(option)], 'Index aus inspect angeben')
  const db = await database()
  try {
    await db.save(tenant, null, states[Number(option)])
  } finally {
    await db.close()
  }
} else {
  const db = await database()
  try {
    switch (cmd) {
      case 'create':
        await db.save(tenant, null, empty(arg, Number(option)))
        break
      case 'demo':
        await db.save(tenant, null, demo())
        break
      case 'backup': {
        const s = await db.read(tenant)
        check(s, 'Mandant fehlt')
        await writeFile(arg, JSON.stringify(s), { flag: 'wx', mode: 0o600 })
        break
      }
      default:
        throw Error('create | demo | inspect | restore | backup')
    }
  } finally {
    await db.close()
  }
}
