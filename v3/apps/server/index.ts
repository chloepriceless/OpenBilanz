import { demo } from '../../packages/core/demo.ts'
import { database } from '../../packages/database/server.ts'
import { createServer } from './server.ts'
import { users } from './auth.ts'
import { serverConfig } from './config.ts'
import { mkdirSync } from 'node:fs'
process.umask(0o077)
const config = serverConfig(
  process.argv.slice(2),
  process.env,
  process.env.ELECTRON_RUN_AS_NODE ? undefined : process.cwd()
)
if (!process.env.DATABASE_URL) {
  mkdirSync(config.directory, { recursive: true })
  process.env.OB_DB = config.database
}
const credentials = users.parse(JSON.parse(process.env.OB_USERS || '[]'))
const db = await database()
if (process.env.OB_DEMO === '1' && !(await db.read('demo'))) await db.save('demo', null, demo())
const app = await createServer(db, credentials, true, config)
app.addHook('onClose', async () => db.close())
const url = await app.listen({
  host: config.host,
  port: config.port,
})
if (process.send) process.send({ url })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void app.close())
