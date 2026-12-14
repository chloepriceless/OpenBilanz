import { corrections, monthOf } from '../accounting/seal.ts'
import { monthStatus } from '../accounting/closing.ts'
import { review } from '../automation/review.ts'
import type { State } from '../core/schema.ts'
import { cashflow } from './index.ts'

export const closingQuestion = 'Was fehlt für den Monatsabschluss?'

export function monthReview(s: State, month: number) {
  const status = monthStatus(s, month)
  const { bank, proofs } = review(s)
  const rows = bank.filter((r) => monthOf(r.date) === month)
  const direct = rows.filter((r) => r.entry).length
  const ready = rows.filter((r) => r.proposal && r.receipt?.reference).length
  const receipts = proofs.filter((p) => monthOf(p.date) === month).length
  const ignored = corrections(s)
  const groups = new Map<string, string[]>()
  for (const e of s.entries) {
    if (
      !e.date.startsWith(status.period) ||
      ignored.has(e.id) ||
      e.debit === '9000' ||
      e.credit === '9000'
    )
      continue
    const key = JSON.stringify([
      e.date,
      e.cents,
      e.debit,
      e.credit,
      e.text.trim().toLowerCase().replace(/\s+/g, ' '),
    ])
    const list = groups.get(key) ?? []
    list.push(e.id)
    groups.set(key, list)
  }
  const duplicates = [...groups.values()].filter((ids) => ids.length > 1)
  const flows = cashflow(s)
  const current = flows[month - 1],
    prev = flows[month - 2]
  const change = current.incoming - current.outgoing
  const prior = prev ? prev.incoming - prev.outgoing : undefined
  const tasks = [
    {
      count: status.drafts,
      page: 'Posteingang',
      action: 'Entwürfe öffnen',
      note: 'Prüfe zuerst die offenen Entwürfe. Ihre Freigabe kann den Bankabgleich verändern.',
      blocking: true,
    },
    {
      count: status.invalid,
      page: 'Journal',
      action: 'Konten prüfen',
      note: 'Prüfe Konten und Buchungsdaten im Monatsjournal.',
      blocking: true,
    },
    {
      count: status.unmatched,
      page: 'Bank',
      action: 'Umsätze prüfen',
      note: direct
        ? 'Beginne mit den eindeutigen Treffern zwischen Bank und Journal.'
        : ready
          ? 'Prüfe die vorbereiteten Kombinationen aus Bankumsatz, Beleg und Konto.'
          : 'Ordne die offenen Bankumsätze zu oder bereite eine Buchung vor.',
      blocking: true,
    },
    {
      count: duplicates.length,
      page: 'Journal',
      action: 'Journal vergleichen',
      note: 'Vergleiche gleichlautende Buchungen mit den Originalunterlagen.',
      blocking: false,
    },
    {
      count: receipts,
      page: 'Belege',
      action: 'Belegtreffer prüfen',
      note: 'Prüfe passende Belege, bevor du weitere Nachweise anforderst.',
      blocking: false,
    },
    {
      count: status.missing - receipts,
      page: 'Fehlende Belege',
      action: 'Nachweise suchen',
      note: 'Ergänze die übrigen Nachweise über die Buchungsdetails.',
      blocking: false,
    },
  ].filter((t) => t.count > 0)
  const state = status.hash
    ? 'Der Monat ist festgeschrieben.'
    : status.canFinalize
      ? 'Die technischen Prüfungen sind erfüllt.'
      : !status.entries && !tasks.length
        ? 'Für diesen Monat sind noch keine Buchungen vorhanden.'
        : 'Die Festschreibung ist noch nicht möglich.'
  const note = [
    state,
    tasks[0]?.note ?? (status.canFinalize ? 'Prüfe vor der Festschreibung noch die Inhalte.' : ''),
  ]
    .join(' ')
    .trim()
  const count = (label: string, value: number) => ({ label, value, unit: 'Anzahl' as const })
  const amount = (label: string, value: number) => ({ label, value, unit: 'EUR-Cent' as const })
  const facts = [
    count('Bank offen', status.unmatched),
    count('Entwürfe', status.drafts),
    count('Ungültig', status.invalid),
    count('Ohne Beleg', status.missing),
    count('Banktreffer im Journal', direct),
    count('Bankentwürfe mit Beleg möglich', ready),
    count('Belegtreffer im Journal', receipts),
    count('Mögliche Doppelbuchungen (Gruppen)', duplicates.length),
    amount('Nettozahlungsfluss', change),
    ...(prior === undefined ? [] : [amount('Nettozahlungsfluss im Vormonat', prior)]),
  ]
  return {
    title: 'Monatsabschluss',
    scope: status.period,
    change,
    prior,
    note,
    facts,
    tasks,
    direct,
    ready,
    receipts,
    duplicates,
  }
}
