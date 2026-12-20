import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { key } from '../../packages/core/schema.ts'
import { database } from '../../packages/database/server.ts'
import { backupReader } from './backup.ts'
import { tools } from './tools.ts'
import { checkDatabaseTarget } from '../server/config.ts'
process.umask(0o077)
const file = process.env.OB_MCP_OB3
if (file && process.env.OB_MCP_WRITE) throw Error('OB3 erlaubt ausschließlich Lesezugriff.')
const tenant = file ? 'backup' : key.parse(process.env.OB_TENANT)
if (!file) checkDatabaseTarget(process.env, process.cwd())
const live = file ? undefined : await database()
const store = live ?? (await backupReader(file!, process.env.OB_MCP_PASSWORD_FILE))
if (!(await store.read(tenant))) throw Error('Mandant fehlt')
const server = tools(store, {
  tenant,
  role: process.env.OB_MCP_WRITE === 'draft' ? 'draft' : 'read',
  name: 'MCP · stdio',
})
server.server.onclose = () => {
  void live?.close()
}
await server.connect(new StdioServerTransport())
