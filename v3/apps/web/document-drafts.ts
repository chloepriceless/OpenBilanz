import { createContext, useMemo, useState } from 'react'
import { z } from 'zod'
import { today, type State } from '../../packages/core/schema.ts'
import { plusDays } from '../../packages/automation/calendar.ts'
import { nextNumber } from '../../packages/invoices/sales.ts'
import type { Quote } from '../../packages/invoices/quotes.ts'
import { inputLine, type Input } from './invoice-lines.tsx'
import { travelInput } from './pricing.tsx'
import { units } from '../../packages/invoices/ledger.ts'

export const QuoteEditor = createContext<(edit: { source?: Quote; convert?: boolean }) => void>(
  () => {}
)
type Contact = State['contacts'][number]
const text = z.string()
const optional = text.optional()
const line = z.object({
  text,
  sku: text,
  quantity: text,
  unit: text,
  rate: text,
  measure: z.enum(Object.keys(units) as (keyof typeof units)[]),
  groupId: optional,
  source: z.number().optional(),
  cost: optional,
  rebate: optional,
  labor: z.boolean().optional(),
  workedOn: optional,
  travel: z
    .object(
      Object.fromEntries(
        Object.keys(travelInput()).map((k) => [k, k === 'roundTrip' ? z.boolean() : text])
      )
    )
    .optional(),
})
const content = z.object({ contact: text, fields: z.record(text, text), lines: z.array(line).max(100) })
const cached = content.extend({
  id: text,
  kind: z.enum(['invoice', 'quote', 'convert']),
  source: optional,
  previous: content.optional(),
})
type Content = { contact: string; fields: Record<string, string>; lines: Input[] }
export type DocumentDraft = Content & {
  id: string
  kind: 'invoice' | 'quote' | 'convert'
  source?: string
  previous?: Content
}
export const titles = {
  invoice: 'Rechnung erstellen',
  quote: 'Angebot erstellen',
  convert: 'Rechnung aus Angebot',
}
type Options = { kind: DocumentDraft['kind']; source?: Quote; partner?: Contact }

function createDraft(s: State, id: string, { kind, source, partner }: Options): DocumentDraft {
  const date = today().startsWith(s.year + '-') ? today() : s.year + '-01-01'
  const contact = partner?.id ?? source?.contactId ?? ''
  const address = source?.address ?? s.contacts.find((c) => c.id === contact)?.address
  return {
    id,
    kind,
    source: source?.id,
    contact,
    fields:
      kind === 'invoice'
        ? {
            direction: partner?.kind === 'Lieferant' ? 'in' : 'out',
            date: today(),
            customer: partner?.name ?? '',
          }
        : {
            number: kind === 'quote' ? nextNumber(s, 'quote') : '',
            date,
            until: plusDays(date, 30),
            due: plusDays(source && date < source.date ? source.date : date, 14),
            customer: source?.customer ?? '',
            description: source?.description ?? '',
            street: address?.street ?? '',
            city: address?.city ?? '',
            zip: address?.zip ?? '',
          },
    lines:
      source?.lines.map((l, i) => ({
        ...inputLine(l),
        cost: source.costs?.[i] != null ? String(source.costs[i]! / 100).replace('.', ',') : undefined,
      })) ?? [],
  }
}

// Server workspaces retain draft data in memory only. Local drafts survive a reload in this tab.
export function useDocumentDrafts(
  s: State,
  scope: string,
  local: boolean,
  go: (page: string, month?: number, search?: string) => void
) {
  const key = 'ob3.edit.v1.' + JSON.stringify([scope, s.year])
  const [byWorkspace, set] = useState<Record<string, DocumentDraft[]>>({})
  const [active, edit] = useState<{ key: string; draft: DocumentDraft }>()
  const [temporary, fallback] = useState<string>()
  const restored = useMemo(() => {
    if (!local) return []
    try {
      const data = JSON.parse(sessionStorage.getItem(key) ?? '[]')
      return cached.array().parse(data) as DocumentDraft[]
    } catch {
      return []
    }
  }, [key, local])
  const drafts = byWorkspace[key] ?? restored
  const draft = active?.key === key ? active.draft : undefined
  function cache(next: DocumentDraft[]) {
    set((prev) => ({ ...prev, [key]: next }))
    if (local)
      try {
        if (next.length) sessionStorage.setItem(key, JSON.stringify(next))
        else sessionStorage.removeItem(key)
        fallback(undefined)
      } catch {
        fallback(key)
      }
  }
  function resume(draft: DocumentDraft) {
    edit({ key, draft })
    go('Dokument')
  }
  function start(options: Options) {
    const id = JSON.stringify([options.kind, options.source?.id, options.partner?.id])
    resume(drafts.find((d) => d.id === id) ?? createDraft(s, id, options))
  }
  function update(next: DocumentDraft) {
    edit({ key, draft: next })
    cache(
      drafts.some((d) => d.id === next.id)
        ? drafts.map((d) => (d.id === next.id ? next : d))
        : [next, ...drafts]
    )
  }
  function clear() {
    if (draft) cache(drafts.filter((d) => d.id !== draft.id))
    edit(undefined)
  }
  function back() {
    go('Rechnungen', 0, draft?.kind === 'invoice' ? '' : '!quotes')
  }
  return { drafts, draft, start, resume, update, clear, back, temporary: temporary === key }
}
