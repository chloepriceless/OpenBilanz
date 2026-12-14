import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { key } from '../../packages/core/schema.ts'
import { database } from '../../packages/database/server.ts'
import { tools } from './tools.ts'
process.umask(0o077)
const tenant = key.parse(process.env.OB_TENANT)
const store = await database()
if (!(await store.read(tenant))) throw Error('Mandant fehlt')
const server = tools(store, {
  tenant,
  role: process.env.OB_MCP_WRITE === 'draft' ? 'draft' : 'read',
  name: 'MCP · stdio',
})
server.server.onclose = () => {
  void store.close()
}
await server.connect(new StdioServerTransport())
