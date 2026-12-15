import { createServer, type IncomingMessage } from 'node:http'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const key = () => randomBytes(24).toString('hex')
const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

async function returned(req: IncomingMessage) {
  const type = req.headers['content-type'] || ''
  if (!/^(multipart\/form-data|application\/x-www-form-urlencoded)(?:;|$)/i.test(type)) throw Error()
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > 4_000_000) throw Error()
    chunks.push(chunk)
  }
  const form = await new Response(Buffer.concat(chunks), {
    headers: { 'Content-Type': type },
  }).formData()
  const items = [...form.entries()].filter(([name]) => name.toLowerCase() === 'warenkorb')
  if (items.length !== 1) throw Error()
  const value = items[0][1]
  const xml = (typeof value === 'string' ? value : await value.text()).trim()
  if (
    xml.length > 2_000_000 ||
    /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|\u0000|\ufffd/i.test(xml) ||
    !/^\s*(?:<\?xml[^?]*\?>\s*)?<(?:\w+:)?Warenkorb(?:\s|>)/.test(xml.replace(/<!--[\s\S]*?-->/g, ''))
  )
    throw Error()
  return xml
}

// Start only on the customer's machine. The browser sends the login straight to the
// explicitly selected shop. Never relay or persist credentials or order data.
export async function idsSession(shop: string) {
  const endpoint = new URL(shop)
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  )
    throw Error('HTTPS-Shopadresse ohne Zugangsdaten, Parameter oder Fragment angeben.')
  const start = '/start/' + key(),
    callback = '/return/' + key()
  let address = '',
    done = false
  const server = createServer({ requestTimeout: 30000, headersTimeout: 12000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    const nonce = key()
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'nonce-" +
        nonce +
        "'; style-src 'nonce-" +
        nonce +
        "'; frame-ancestors 'none'; base-uri 'none'; form-action " +
        endpoint.origin
    )
    function reject() {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('IDS-Rückgabe prüfen.')
    }
    if (!address || 'http://' + req.headers.host !== address || done) return reject()
    if (req.url === start && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OpenBilanz · IDS Connect</title>
      <style nonce="${nonce}">body{font:16px/1.5 system-ui;color:#162e43;background:#f1f5f7;margin:5vh auto;padding:16px;max-width:560px}form{background:white;border-radius:16px;padding:24px}label, input{display:block;width:100%;margin:8px 0;box-sizing:border-box}button,input{font:inherit;padding:10px;border:1px solid #c9d6db;border-radius:8px}button{background:#08685e;color:white;cursor:pointer}b{overflow-wrap:anywhere}</style>
      <h1>IDS Connect · 2.5</h1><p>Prüfe vor der Anmeldung die Shopadresse. Dein Browser sendet die Angaben direkt an <b>${escape(endpoint.href)}</b>.</p>
      <form method="post" enctype="multipart/form-data" action="${escape(endpoint.href)}" autocomplete="off">
      <input type="hidden" name="Version" value="2.5"><input type="hidden" name="hookurl" value="${address + callback}">
      <label>Kundennummer<input name="kndnr" maxlength="50"></label>
      <label>Benutzername<input name="name_kunde" maxlength="50"></label>
      <label>Passwort<input type="password" name="pw_kunde" autocomplete="off" maxlength="50"></label>
      <label>Optionalen IDS-Warenkorb in den Shop übertragen<input id="file" type="file" accept=".xml"></label>
      <input type="hidden" name="warenkorb" id="xml" disabled>
      <p role="status" id="notice">Im Shop den Warenkorb an die Handwerkersoftware zurückgeben. Die heruntergeladene XML-Datei in OpenBilanz öffnen.</p>
      <button type="submit" name="action" value="WKE">Shop öffnen · Warenkorb empfangen</button></form>
      <script nonce="${nonce}">
      const form=document.querySelector('form'),file=document.getElementById('file'),xml=document.getElementById('xml'),submit=form.querySelector('button'),notice=document.getElementById('notice')
      file.onchange=async()=>{
        submit.disabled=true;xml.value='';xml.disabled=true
        const current=file.files[0]
        if(!current){submit.value='WKE';submit.textContent='Shop öffnen · Warenkorb empfangen';submit.disabled=false;notice.textContent='Kein Warenkorb ausgewählt.';return}
        try{
          if(current.size>1000000)throw Error()
          const value=await current.text()
          if(current!==file.files[0])return
          if(/<!DOCTYPE|<!ENTITY/i.test(value))throw Error()
          const doc=new DOMParser().parseFromString(value,'application/xml')
          const rows=doc.getElementsByTagNameNS('*','OrderItem')
          if(doc.documentElement.localName!=='Warenkorb'||!rows.length||rows.length>100||doc.querySelector('parsererror'))throw Error()
          notice.textContent=rows.length+' Positionen. Beim Senden wird die gesamte gewählte XML-Datei an den Shop übertragen.'
          xml.value=value;xml.disabled=false;submit.value='WKS';submit.textContent='Warenkorb an Shop senden';submit.disabled=false
        }catch{notice.textContent='Bitte eine gültige IDS-Warenkorbdatei auswählen.'}
      }</script></html>`)
      return
    }
    if (req.url !== callback || req.method !== 'POST' || req.headers.origin !== endpoint.origin)
      return reject()
    try {
      const data = await returned(req)
      if (done) return reject()
      done = true
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="IDS-Rueckgabe.xml"',
      })
      res.end(data)
      server.close()
    } catch {
      reject()
    }
  })
  server.maxConnections = 8
  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', ok)
  })
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error()
  address = 'http://127.0.0.1:' + addr.port
  const timer = setTimeout(() => server.close(), 30 * 60000)
  server.on('close', () => clearTimeout(timer))
  return { url: address + start, close: () => server.close() }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  idsSession(process.argv[2])
    .then(({ url }) =>
      console.log('IDS Connect · auf diesem Gerät im Browser öffnen · 30 Minuten gültig\n' + url)
    )
    .catch(() => {
      console.error('IDS-HTTPS-Adresse ohne Zugangsdaten angeben und lokalen Port prüfen.')
      process.exitCode = 1
    })
}
