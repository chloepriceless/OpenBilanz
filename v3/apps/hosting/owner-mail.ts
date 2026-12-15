import { randomInt, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import { hash, type Storage, type Org } from './storage.ts'
import { requireThat } from './access.ts'

export const address = z.email().max(254)
type Job = {
  id: string
  kind: 'verify' | 'login' | 'invoice'
  code?: string
  attempts: number
  next: number
}
export type MailSettings = {
  address: string
  confirmed: boolean
  invoices: boolean
  lastRequest: number
  challenge?: { digest: string; expires: number; tries: number }
  pending?: Job
}
export type SendMail = (message: { to: string; subject: string; text: string }) => Promise<void>
export function smtp2go(file: string): SendMail | undefined {
  if (!existsSync(file)) return
  try {
    const { from, user, password } = z
      .strictObject({ from: address, user: z.string().min(1), password: z.string().min(1) })
      .parse(JSON.parse(readFileSync(file, 'utf8')))
    const transport = nodemailer.createTransport({
      host: 'mail.smtp2go.com',
      port: 465,
      secure: true,
      auth: { user, pass: password },
      tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 12000,
      disableFileAccess: true,
      disableUrlAccess: true,
    })
    return async (message) => {
      const info = await transport.sendMail({ ...message, from: { name: 'OpenBilanz', address: from } })
      if (info.accepted.length !== 1) throw Error('Zustellung fehlgeschlagen.')
    }
  } catch {
    console.warn('E-Mail-Versand deaktiviert. Konfiguration prüfen.')
  }
}

const maxAttempts = 4
const action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('status') }),
  z.strictObject({ action: z.literal('request'), address }),
  z.strictObject({
    action: z.literal('confirm'),
    code: z.string().regex(/^\d{8}$/),
    invoices: z.boolean(),
  }),
  z.strictObject({ action: z.literal('login') }),
  z.strictObject({ action: z.literal('invoices'), enabled: z.boolean() }),
  z.strictObject({ action: z.literal('remove') }),
])
function job(kind: Job['kind'], code?: string): Job {
  return { kind, id: randomUUID(), attempts: 0, next: Date.now(), code }
}
export function queueInvoice(org: Org) {
  if (org.mail?.confirmed && org.mail.invoices) org.mail.pending = job('invoice')
}
export function requestAddress(org: Org, to: string) {
  const code = String(randomInt(10000000, 100000000))
  org.mail = {
    address: address.parse(to),
    confirmed: false,
    invoices: false,
    lastRequest: Date.now(),
    challenge: { digest: hash(code), expires: Date.now() + 20 * 60000, tries: 0 },
    pending: job('verify', code),
  }
}
export function mailAction(db: Storage, org: Org, body: unknown, enabled: boolean) {
  const data = action.parse(body)
  const current = org.mail
  let invalid = false
  if (data.action === 'remove') delete org.mail
  else if (data.action !== 'status') {
    requireThat(enabled)
    if (data.action === 'request') {
      requireThat(!current?.confirmed)
      requireThat(!current || Date.now() - current.lastRequest >= 60000, 429)
      requestAddress(org, data.address)
    } else if (data.action === 'confirm') {
      const c = current?.challenge
      requireThat(current && c && c.expires > Date.now() && c.tries < 5, 409)
      c.tries++
      if (hash(data.code) !== c.digest) invalid = true
      else {
        current.confirmed = true
        current.invoices = data.invoices
        delete current.challenge
        delete current.pending
      }
    } else {
      requireThat(current?.confirmed)
      if (data.action === 'login') {
        requireThat(
          Date.now() - current.lastRequest >= 60000 &&
            (!current.pending || current.pending.attempts >= maxAttempts),
          429
        )
        current.lastRequest = Date.now()
        current.pending = job('login')
      } else {
        current.invoices = data.enabled
        if (!data.enabled && current.pending?.kind === 'invoice') delete current.pending
      }
    }
  }
  if (data.action !== 'status') db.save(org)
  const m = org.mail
  return {
    enabled,
    address: m?.address,
    confirmed: m?.confirmed,
    invoices: m?.invoices,
    invalid,
    expired: !!m?.challenge && (m.challenge.expires <= Date.now() || m.challenge.tries >= 5),
    pending: !!m?.pending,
    failed: (m?.pending?.attempts ?? 0) >= maxAttempts,
  }
}

// SMTP runs outside SQLite transactions. A later write must never resurrect a removed address.
export class MailQueue {
  private sending = new Set<string>()
  constructor(
    private db: Storage,
    private send: SendMail
  ) {}
  async deliver(domain: string) {
    if (this.sending.has(domain)) return
    const org = this.db.get(domain),
      m = org?.mail,
      j = m?.pending
    if (
      !org ||
      org.plan.status !== 'active' ||
      !m ||
      !j ||
      j.next > Date.now() ||
      j.attempts >= maxAttempts
    )
      return
    if (j.kind === 'verify' && (!m.challenge || m.challenge.expires <= Date.now())) return
    if (j.kind !== 'verify' && !m.confirmed) return
    if (j.kind === 'invoice' && !m.invoices) return
    const link = 'https://' + domain + '/'
    const invoice = j.kind === 'invoice'
    const text = invoice
      ? 'In OpenBilanz ist eine neue Testrechnung verfügbar. Es wurde kein echtes Geld abgebucht.\n\nAbrechnung öffnen\n' +
        link +
        '#abrechnung'
      : 'Deine persönliche OpenBilanz-Anmeldeseite\n' +
        link +
        (j.code
          ? '\n\nBestätige die E-Mail-Adresse nach der Anmeldung unter „Abrechnung“ mit diesem Code (20 Minuten gültig)\n' +
            j.code +
            '\n\nDer Code bestätigt nur die E-Mail-Adresse. Er öffnet keinen Tresor.'
          : '')
    this.sending.add(domain)
    try {
      await this.send({
        to: m.address,
        subject: invoice ? 'OpenBilanz · Neue Testrechnung' : 'OpenBilanz · Dein Anmeldelink',
        text:
          text +
          '\n\nDu brauchst weiterhin deinen Passkey. Falls du diese Nachricht nicht erwartet hast, kannst du sie ignorieren.',
      })
      const latest = this.db.get(domain)
      if (latest?.mail?.pending?.id === j.id) {
        delete latest.mail.pending
        this.db.save(latest)
      }
    } catch {
      const latest = this.db.get(domain)
      if (latest?.mail?.pending?.id === j.id) {
        const pending = latest.mail.pending
        pending.next = Date.now() + 60000 * 2 ** pending.attempts++
        this.db.save(latest)
      }
    } finally {
      this.sending.delete(domain)
    }
  }
}
