import { z } from 'zod'
import { key, type State } from '../core/schema.ts'

const month = z.int().min(1).max(12)
const digits = z.string().regex(/^\d{1,12}$/)
const paper = z.strictObject({ kind: z.enum(['quote', 'invoice']), id: key })
const scope = z.union([
  paper,
  z.strictObject({
    kind: z.literal('advisor'),
    month,
    advisor: digits,
    client: digits,
    attachments: z.boolean(),
  }),
])
export type Scope = z.infer<typeof scope>
export const serviceInput = z.strictObject({
  tenant: key,
  revision: z.int().nonnegative(),
  request: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('status') }),
    z.strictObject({ type: z.literal('share'), scope, days: z.int().min(1).max(90) }),
    z.strictObject({ type: z.literal('revoke'), id: key }),
    z.strictObject({ type: z.literal('bank'), month }),
    z.strictObject({ type: z.literal('mailbox') }),
    z.strictObject({ type: z.literal('paperless') }),
    z.strictObject({
      type: z.literal('send'),
      paper,
      email: z.email(),
      acknowledge: z.int().positive().optional(),
      confirm: z.literal(true),
    }),
  ]),
})
export type Request = z.infer<typeof serviceInput>['request']
export type Listing = { id: string; title: string; expires: string }
export type Result = {
  message?: string
  token?: string
  links?: Listing[]
  bank?: boolean
  smtp?: boolean
  imap?: boolean
  historical?: boolean
  paperless?: boolean
  minutes?: number
}
export type PortalView = {
  title: string
  company: string
  expires: string
  decision?: boolean
  status?: string
  until?: string
  advisor: boolean
}
export const standard = {
  subject: '{{Typ}} {{Nummer}} · {{Firma}}',
  body: 'Guten Tag {{Kunde}},\n\nanbei erhalten Sie die Unterlagen zu „{{Betreff}}“.\n\nFreundliche Grüße\n{{Firma}}',
}
export function papers(s: State) {
  const rows = [
    ...s.quotes
      .filter((q) => q.paper)
      .map((q) => ({
        kind: 'quote' as const,
        id: q.id,
        Typ: 'Angebot',
        Nummer: q.number,
        Kunde: q.customer,
        Betreff: q.description,
        Firma: s.company,
        contact: q.contactId,
      })),
    ...s.letters.flatMap((l) => {
      const i = s.invoices.find((x) => x.id === l.invoice)
      return i
        ? [
            {
              kind: 'invoice' as const,
              id: i.id,
              Typ: 'Rechnung',
              Nummer: l.number,
              Kunde: l.recipient,
              Betreff: i.description,
              Firma: l.company,
              contact: i.contactId,
            },
          ]
        : []
    }),
  ]
  return rows.map(({ kind, id, contact, ...data }) => {
    const email = s.contacts.find(
      (c) => c.id === contact && !c.archived && c.name === data.Kunde && c.kind !== 'Lieferant'
    )?.email
    const render = (text: string) =>
      text.replace(
        /\{\{(Typ|Nummer|Kunde|Betreff|Firma)\}\}/g,
        (_, name: keyof typeof data) => data[name]
      )
    const source = s.business?.templates?.[kind] ?? standard
    return {
      scope: { kind, id },
      title: data.Typ + ' ' + data.Nummer,
      customer: data.Kunde,
      email,
      subject: render(source.subject).replace(/[\r\n]+/g, ' '),
      body: render(source.body),
    }
  })
}
