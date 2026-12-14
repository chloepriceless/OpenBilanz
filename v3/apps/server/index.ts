import { demo } from '../../packages/core/demo.ts'
import { database } from '../../packages/database/server.ts'
import { createServer } from './server.ts'
import { users } from './auth.ts'
process.umask(0o077)
const credentials = users.parse(JSON.parse(process.env.OB_USERS || '[]'))
const db = await database()
if (process.env.OB_DEMO === '1' && !(await db.read('demo'))) await db.save('demo', null, demo())
const app = await createServer(db, credentials)
app.addHook('onClose', async () => db.close())
const url = await app.listen({
  host: process.env.OB_HOST || '127.0.0.1',
  port: Number(process.env.PORT || 3300),
})
if (process.send) process.send({ url })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void app.close())
