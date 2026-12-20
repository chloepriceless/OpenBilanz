import { assetRegister } from '../../../packages/accounting/assets.ts'
import { closingHistory } from '../../../packages/accounting/history.ts'
import { fiscalFields } from '../../../packages/accounting/fiscal.ts'
import { statement, editions, journalSource } from '../../../packages/accounting/statements.ts'
import { numberTaken } from '../../../packages/invoices/cancel.ts'
import {
  fileView,
  protectedRows,
  rowId,
  sealablePair,
  type FileAction,
} from '../../../packages/accounting/year-files.ts'
import { fileVat } from '../../../packages/tax/ustva.ts'
import { withVatDates } from '../../../packages/tax/index.ts'
import { today } from '../../../packages/core/schema.ts'
import type { State } from '../../../packages/core/schema.ts'
import legacy from '../../../packages/fachlogik/index.cjs'
import type { V2Record } from '../../../packages/database/v2.ts'

// This adapter never accesses the old IndexedDB or the V2 server. Every mutation
// passes through the active V3 store with the expected revision and actor.
export function fileStore(
  s: State,
  label: string,
  commit: (a: FileAction) => Promise<State>,
  reload?: () => Promise<State>
) {
  const sealablePairs = (state: State) =>
    new Set(state.entries.filter((e) => sealablePair(state, e)).map(rowId))
  let current = s
  let book = fileView(s)
  let locked = protectedRows(current)
  let pairs = sealablePairs(current)
  let active = String(
    book.abschluesse.find((c) => c.id === book.connected)?.mandantId ??
      book.mandanten[0]?.id ??
      'standard'
  )
  let busy = false
  let afterSave: (() => void) | undefined
  const company = () => book.unternehmen.find((u) => u.mandantId === active)
  const closings = () => book.abschluesse.filter((a) => a.mandantId === active)
  const get = (id: unknown) => closings().find((a) => a.id === id)
  function replace(next: State) {
    current = next
    book = fileView(next)
    locked = protectedRows(current)
    pairs = sealablePairs(current)
  }
  async function save(op: FileAction['op'], data: Partial<FileAction> = {}) {
    if (busy) throw Error('Speicherung läuft. Bitte erneut versuchen.')
    busy = true
    try {
      const next = await commit({ type: 'yearFile', op, mandant: active, ...data })
      replace(next)
    } finally {
      busy = false
    }
    if (op !== 'export') afterSave?.()
  }
  return {
    onSave: (listener: () => void) => {
      afterSave = listener
    },
    fontkit: async () => (await import('@pdf-lib/fontkit')).default,
    statement: (firm: V2Record, closing: V2Record, edition?: Parameters<typeof statement>[2]) => {
      if (!book.connected || closing.id !== book.connected || !get(closing.id))
        return statement(firm, closing, edition)
      const { nativeRegister, legacyGross } = journalSource(current).firm
      return statement({ ...firm, nativeRegister, legacyGross }, closing, edition)
    },
    journalVat: (id: string, from: string, to: string, extra: Parameters<typeof fileVat>[3]) =>
      id && id === book.connected && get(id) ? fileVat(current, from, to, extra) : undefined,
    fiscalFields,
    editions,
    connected: book.connected,
    modus: 'website',
    label,
    unterstuetztExport: true,
    saving: () => busy,
    closingHistory: () => closingHistory(current, active),
    procedureHistory: () =>
      current.log.flatMap(({ revision, at, by, role, accessId, changes }) =>
        (changes ?? [])
          .filter((c) => c.area === 'Verfahrensdokumentation' && c.id === active)
          .map(({ before, after }) => ({ revision, at, by, role, accessId, before, after }))
      ),
    history: () =>
      current.log.flatMap(({ revision, at, by, role, accessId, journal }) =>
        (journal ?? [])
          .filter((j) => j.mandant === active)
          .map((j) => ({ revision, at, by, role, accessId, ...j }))
      ),
    managedDepreciation: (closing: string) =>
      new Set(
        closing === book.connected
          ? assetRegister(current)
              .filter((a) => a.posted || a.pending)
              .map((a) => a.registerSource)
              .filter(Boolean)
          : []
      ),
    protectedRow: (closing: string, key: string) => closing === book.connected && locked.has(key),
    canSeal: (closing: string, key: string) =>
      closing !== book.connected || !locked.has(key) || pairs.has(key),
    reserved: (value: string) => book.connected && get(book.connected) && numberTaken(current, value),
    backupStatus: async () => ({
      exportiertAm: book.exported?.at,
      aenderungen: current.revision - (book.exported?.revision ?? 0),
    }),
    deadlines: (firm: unknown, summaries: unknown[], day = today()) =>
      withVatDates(
        book.connected && get(book.connected) ? current : undefined,
        legacy.dates.naechsteFristen(firm, summaries, day),
        day
      ),
    connectedCompany: () => !!book.connected && !!get(book.connected),
    usedAccount: (nr: string) =>
      closings().some(
        (c) =>
          Array.isArray(c.buchungen) &&
          c.buchungen.some((b) => String(b.soll) === String(nr) || String(b.haben) === String(nr))
      ),
    getMandant: () => active,
    setMandant: (m: string) => {
      if (!busy) active = m
    },
    async mandantAnlegen(name: string) {
      const mandant = name.replace(/[^A-Za-z0-9_.-]/g, '_')
      if (book.mandanten.some((m) => m.id === mandant)) return { ok: false }
      await save('create', { mandant, name })
      return { ok: true, id: mandant }
    },
    async ladeState() {
      return structuredClone({
        unternehmen: company(),
        mandanten: book.mandanten,
        aktiverMandant: active,
        abschluesse: closings().map(legacy.fileJournal.kurzinfo),
      })
    },
    // Resolve only within the currently selected company, including for synchronous printing.
    vorjahr(id: string) {
      return structuredClone(get(id))
    },
    async ladeAbschluss(id: string) {
      return structuredClone(get(id))
    },
    async neuLaden(id: string) {
      if (busy) throw Error('Speicherung läuft. Bitte erneut versuchen.')
      busy = true
      try {
        if (reload) replace(await reload())
        return structuredClone(get(id))
      } finally {
        busy = false
      }
    },
    async speichereAbschluss(closing: V2Record, templateUses?: FileAction['templateUses']) {
      await save('save', { closing, ...(templateUses?.length ? { templateUses } : {}) })
      return structuredClone(get(closing.id))
    },
    async speichereUnternehmen(firm: V2Record) {
      await save('company', { firm })
      return structuredClone(company())
    },
    async speichereRechnung(firm: V2Record, closing: V2Record) {
      await save('invoice', { closing, firm })
      return structuredClone({ unternehmen: company(), abschluss: get(closing.id) })
    },
    async loescheAbschluss(id: string) {
      await save('remove', { closing: { id } })
      return true
    },
    async leereMandant() {
      await save('clear')
      return true
    },
    async leseSnapshot() {
      const { mandanten, unternehmen, abschluesse } = book
      return structuredClone({
        version: 2,
        mandanten,
        unternehmen,
        abschluesse,
        stand: current.revision,
      })
    },
    async markiereExport(stand: number) {
      if (stand !== current.revision || busy) return false
      await save('export')
      return true
    },
  }
}
