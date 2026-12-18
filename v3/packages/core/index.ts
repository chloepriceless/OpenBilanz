import { intactHistory, recordChanges } from '../accounting/history.ts'
import { fileClosing, journalDate } from '../accounting/company.ts'
import { independent, updateFiles } from '../accounting/year-files.ts'
import { splitBooking } from '../accounting/split.ts'
import { settings } from '../tax/ustva.ts'
import { updateAccount } from '../invoices/time-account.ts'
import { accountNumber } from '../invoices/giro.ts'
import { businessChange, businessIntact } from '../reporting/business.ts'
import { salesChange } from '../invoices/sales.ts'
import { updateJob } from '../invoices/jobs.ts'
import { addQuote, convertQuote } from '../invoices/quotes.ts'
import { addPlan, prepareInvoices, validateSlot } from '../invoices/plans.ts'
import { markNotice } from '../invoices/notices.ts'
import { automatic } from '../automation/auto.ts'
import { linkProofs, prepareBank } from '../automation/review.ts'
import { issue } from '../invoices/issue.ts'
import { cancelInvoice, settlePayment, undoAllowance } from '../invoices/cancel.ts'
import { generate, validateSeries, occurrences } from '../automation/recurring.ts'
import { acquisitions, assetRegister, reopenDepreciation } from '../accounting/assets.ts'
import { applyPayment, validateInvoice } from '../invoices/index.ts'
import { monthStatus, reversalBlock, validateBank } from '../accounting/closing.ts'
import {
  reversalLinks,
  digest,
  monthOf,
  corrections,
  sourceRow,
  documentHash,
} from '../accounting/seal.ts'
import { action, check, id, proposal, schema, textHash, type State, type Action } from './schema.ts'
import { valid, finder, matches } from '../accounting/index.ts'
import { authorize, needed, type Actor } from '../permissions/index.ts'
import { fingerprint, reconcile } from '../banking/index.ts'
function get<T extends { id: string }>(xs: T[], key: string) {
  const x = xs.find((x) => x.id === key)
  check(x, 'Eintrag fehlt oder wurde bereits verarbeitet')
  return x
}

export function change(state: State, input: Action, actor: Actor) {
  const a = action.parse(input)
  authorize(actor, needed(a))
  check(intactHistory(state), 'Abweichende Prüfsumme des Arbeitsbereichs. Gesicherten Stand prüfen.')
  check(!independent(state) || a.type === 'yearFile', 'Diesen Bestand unter Jahresakten bearbeiten.')
  const fixed = fileClosing(state)?.status === 'FESTGESTELLT'
  const s = structuredClone(state)
  const at = new Date().toISOString()
  const ref = ('id' in a ? a.id : undefined) ?? id()
  const journal: NonNullable<State['log'][number]['journal']> = []
  let description: string = a.type
  const draft = proposal.safeParse(a)
  if (draft.success) {
    const value = draft.data
    if (value.type === 'booking') {
      check(!fixed, 'Der Abschluss ist festgestellt und schreibgeschützt.')
      valid(s, value.payload)
      const bank = value.payload.bank
      if (bank)
        check(
          !s.drafts.some((d) => d.value.type === 'booking' && d.value.payload.bank === bank),
          'Für diesen Umsatz liegt bereits ein Entwurf vor.'
        )
    }
    if (value.type === 'invoice') validateInvoice(s, value.payload)
    if (value.type === 'bank') validateBank(s, value.payload)
    if (value.type === 'rule' && value.replace) {
      get(s.rules, value.replace)
      check(
        !s.drafts.some((d) => d.value.type === 'rule' && d.value.replace === value.replace),
        'Für diese Regel liegt bereits eine Änderung vor'
      )
    }
    if (value.type === 'rule')
      check(finder(s)(value.payload.account) && value.payload.account !== '1800', 'Gegenkonto prüfen')
    check(
      !s.drafts.some((d) => JSON.stringify(d.value) === JSON.stringify(value)),
      'Identischer Entwurf bereits vorhanden'
    )
    s.drafts.push({ id: ref, by: actor.name, value })
  } else
    switch (a.type) {
      case 'yearFile':
        description = updateFiles(s, a, journal)
        break
      case 'approve':
      case 'reject': {
        const { value: v, depreciation, series, slot: invoiceSlot } = get(s.drafts, a.id)
        s.drafts = s.drafts.filter((d) => d.id !== a.id)
        description += ' ' + v.type
        if (a.type === 'reject') {
          const quote = s.quotes.find((q) => q.invoice === a.id)
          if (quote) delete quote.invoice
          for (const j of s.jobs) j.bills = j.bills.filter((b) => b.invoice !== a.id)
          break
        }
        if (a.taxRate) {
          check(
            v.type === 'booking' && v.payload.bank && v.payload.taxRate === undefined,
            'Steuersatz nur für Bankentwürfe ohne Aufteilung ergänzen.'
          )
          v.payload.taxRate = a.taxRate
        }
        switch (v.type) {
          case 'booking': {
            valid(s, v.payload)
            const { base, tax } = splitBooking(v.payload, settings(s).small)
            if (series) {
              const slot = occurrences(s, get(s.series, series)).find((x) => x.date === v.payload.date)
              check(
                slot && slot.status !== 'Gebucht' && slot.status !== 'Entwurf',
                'Serientermin bereits belegt'
              )
            }
            if (v.payload.bank) get(s.bank, v.payload.bank).entry = ref
            s.entries.push({
              ...base,
              id: ref,
              locked: false,
              ...(depreciation ? { depreciation } : {}),
              ...(series ? { series } : {}),
            })
            if (tax) {
              valid(s, tax)
              s.entries.push({
                ...tax,
                id: id(),
                locked: false,
                taxOf: ref,
                proof: 'Steueranteil zu ' + ref,
              })
              description += ' · ' + v.payload.taxRate + ' %'
            }
            break
          }
          case 'rule':
            check(finder(s)(v.payload.account) && v.payload.account !== '1800', 'Gegenkonto prüfen')
            if (v.replace) {
              const prior = get(s.rules, v.replace)
              s.rules[s.rules.indexOf(prior)] = { id: ref, ...v.payload, paused: prior.paused }
              description = 'Regel ersetzt · ' + v.replace
            } else s.rules.push({ id: ref, ...v.payload })
            break
          case 'invoice':
            validateInvoice(s, v.payload)
            if (invoiceSlot) validateSlot(s, invoiceSlot, v.payload)
            s.invoices.push({ id: ref, ...v.payload, ...(invoiceSlot ? { slot: invoiceSlot } : {}) })
            break
          case 'bank': {
            validateBank(s, v.payload)
            const before = s.bank.length
            const seen = new Map<string, number>()
            for (const r of s.bank) {
              const k = fingerprint(r)
              seen.set(k, (seen.get(k) ?? 0) + 1)
            }
            const counted = new Map<string, number>()
            for (const row of v.payload) {
              const hash = fingerprint(row)
              const n = row.sourceId ? 1 : (counted.get(hash) ?? 0) + 1
              counted.set(hash, n)
              if (n > (seen.get(hash) ?? 0)) {
                s.bank.push({ ...row, id: id() })
                seen.set(hash, n)
              }
            }
            check(s.bank.length > before, 'Alle Bankumsätze bereits vorhanden')
            description += ' ' + (s.bank.length - before) + '/' + v.payload.length
          }
        }
        break
      }
      case 'smallBusiness':
      case 'vatSettings':
      case 'fileVat':
      case 'allocate':
      case 'purchase':
      case 'receivePurchase':
      case 'cancelPurchase':
      case 'countStock':
      case 'movement':
      case 'minimum':
      case 'drive':
      case 'cancelDrive':
      case 'mailTemplate':
      case 'ignoreHint':
      case 'learnedBatch':
        description = businessChange(s, a, actor.name, ref)
        break
      case 'numbering':
      case 'quoteStatus':
      case 'dispatch':
      case 'importContacts':
        description = salesChange(s, a)
        break
      case 'timeAccount':
      case 'timeEvent':
      case 'removeTimeEvent':
      case 'removeTimeAccount':
        description = updateAccount(s, a, ref)
        break
      case 'job':
      case 'startTimer':
      case 'tickTimer':
      case 'discardTimer':
      case 'recordJob':
      case 'removeJobItem':
      case 'costJob':
      case 'billJob':
        description = updateJob(s, a, ref, actor.name)
        break
      case 'pricing':
        check(
          s.articles.every((x) => !x.groupId || a.payload.groups?.some((g) => g.id === x.groupId)),
          'Zugeordnete Warengruppen zuerst in den Artikeln ändern.'
        )
        s.pricing = a.payload
        description = 'Kalkulation für Material und Anfahrt geändert'
        break
      case 'profile':
        s.profile = a.profile
        description = 'Profil · ' + (a.profile === 'solo' ? 'Einzelunternehmen' : 'Kapitalgesellschaft')
        break
      case 'quote':
        addQuote(s, a.payload, ref)
        description = 'Angebot · ' + a.payload.number
        break
      case 'convertQuote':
        check(!s.jobs.some((j) => j.quoteId === a.id), 'Bitte über den zugehörigen Auftrag abrechnen.')
        check(
          get(s.quotes, a.id).history?.at(-1)?.status !== 'Abgelehnt',
          'Abgelehntes Angebot zuerst wieder öffnen.'
        )
        convertQuote(s, get(s.quotes, a.id), a, actor.name)
        description = 'Angebot als Rechnungsentwurf übernommen'
        break
      case 'importArticles': {
        const used = new Set(s.articles.map((x) => x.sku?.toLowerCase()))
        for (const row of a.payload) {
          check(
            row.kind === 'Artikel' && row.sku && !used.has(row.sku.toLowerCase()),
            'Artikelnummer fehlt oder ist bereits vorhanden.'
          )
          check(
            !row.groupId || s.pricing?.groups?.some((g) => g.id === row.groupId),
            'Warengruppe prüfen.'
          )
          s.articles.push({ ...row, id: id() })
          used.add(row.sku.toLowerCase())
        }
        description = 'Artikel importiert · ' + a.payload.length
        break
      }
      case 'article': {
        check(
          !a.payload.groupId || s.pricing?.groups?.some((g) => g.id === a.payload.groupId),
          'Warengruppe prüfen.'
        )
        check(
          !s.articles.some(
            (x) =>
              x.id !== a.id && a.payload.sku && x.sku?.toLowerCase() === a.payload.sku.toLowerCase()
          ),
          'Artikelnummer bereits vergeben.'
        )
        if (a.id) {
          const old = get(s.articles, a.id)
          if (s.business?.moves.some((m) => m.article === a.id))
            check(
              (old.measure ?? 'C62') === (a.payload.measure ?? 'C62') && old.sku === a.payload.sku,
              'Einheit und Artikelnummer nach Lagerbewegungen nicht mehr ändern.'
            )
          s.articles[s.articles.indexOf(old)] = { ...a.payload, id: old.id, archived: old.archived }
        } else s.articles.push({ ...a.payload, id: ref })
        description = (a.id ? 'Artikel geändert · ' : 'Artikel angelegt · ') + a.payload.name
        break
      }
      case 'archiveArticle':
        get(s.articles, a.id).archived = a.archived
        description = a.archived ? 'Artikel archiviert' : 'Artikel aktiviert'
        break
      case 'contact': {
        check(
          !s.contacts.some(
            (c) => c.id !== a.id && c.name.toLowerCase() === a.payload.name.toLowerCase()
          ),
          'Kontaktname bereits vergeben'
        )
        check(
          !a.payload.discount || a.payload.kind !== 'Lieferant',
          'Kundenrabatt ist nur für Kunden möglich.'
        )
        if (a.id)
          Object.assign(get(s.contacts, a.id), a.payload, {
            address: a.payload.address,
            discount: a.payload.discount,
            vatId: a.payload.vatId,
            buyerReference: a.payload.buyerReference,
          })
        else s.contacts.push({ id: ref, ...a.payload })
        description = (a.id ? 'Kontakt geändert · ' : 'Kontakt angelegt · ') + a.payload.name
        break
      }
      case 'archiveContact':
        get(s.contacts, a.id).archived = a.archived
        description = a.archived ? 'Kontakt archiviert' : 'Kontakt aktiviert'
        break
      case 'stationery':
        check(accountNumber(a.payload.iban), 'IBAN prüfen.')
        s.stationery = { ...a.payload, iban: accountNumber(a.payload.iban)! }
        for (const quote of s.quotes) if (!quote.paper) quote.paper = structuredClone(s.stationery)
        description = 'Briefpapier aktualisiert'
        break
      case 'issue':
        description = 'Rechnung ausgestellt · ' + a.number + ' · ' + issue(s, a)
        break
      case 'scenario':
        if (a.id) Object.assign(get(s.scenarios, a.id), a.payload)
        else s.scenarios.push({ id: ref, ...a.payload })
        description = 'Planung gespeichert · ' + a.payload.name
        break
      case 'removeScenario':
        get(s.scenarios, a.id)
        s.scenarios = s.scenarios.filter((x) => x.id !== a.id)
        description = 'Planung entfernt'
        break
      case 'pauseRule':
        get(s.rules, a.id).paused = a.paused
        description = a.paused ? 'Regel pausiert' : 'Regel aktiviert'
        break
      case 'moveRule': {
        const r = get(s.rules, a.id),
          i = s.rules.indexOf(r),
          to = i + (a.up ? -1 : 1)
        check(to >= 0 && to < s.rules.length, 'Position prüfen')
        s.rules.splice(i, 1)
        s.rules.splice(to, 0, r)
        description = 'Regel verschoben · Position ' + (to + 1)
        break
      }
      case 'task':
        s.tasks.push({ id: ref, ...a.payload, done: false })
        description = 'Aufgabe erfasst'
        break
      case 'setDone':
        get(s.tasks, a.id).done = a.done
        description = a.done ? 'Aufgabe erledigt' : 'Aufgabe wieder geöffnet'
        break
      case 'invoicePlan':
        addPlan(s, get(s.invoices, a.invoice), a.payload, ref)
        description = 'Rechnungsserie angelegt · ' + a.payload.name
        break
      case 'pauseInvoicePlan':
        get(s.invoicePlans, a.id).paused = a.paused
        description = a.paused ? 'Rechnungsserie pausiert' : 'Rechnungsserie fortgesetzt'
        break
      case 'prepareInvoices':
        prepareInvoices(s, get(s.invoicePlans, a.id), a.dates, actor.name)
        description = 'Rechnungsentwürfe · ' + a.dates.join(', ')
        break
      case 'series':
        validateSeries(s, a.payload)
        s.series.push({ id: ref, ...a.payload, paused: false })
        description = 'Buchungsserie angelegt'
        break
      case 'pauseSeries':
        get(s.series, a.id).paused = a.paused
        description = a.paused ? 'Buchungsserie pausiert' : 'Buchungsserie fortgesetzt'
        break
      case 'schedule':
        generate(s, get(s.series, a.id), a.dates, actor.name)
        description = 'Serienentwürfe · ' + a.dates.join(', ')
        break
      case 'prepareBank':
        prepareBank(s, a.rows, actor.name)
        description = 'Bankentwürfe mit Beleg · ' + a.rows.length
        break
      case 'linkProofs':
        linkProofs(s, a.rows)
        description = 'Nachweise ergänzt · ' + a.rows.length
        break
      case 'autoReconcile': {
        check(s.revision === a.revision, 'Stand geändert. Treffer neu prüfen.')
        const { matches: pairs, drafts } = automatic(s, a.month)
        check(pairs.length + drafts.length > 0, 'Keine eindeutigen Treffer.')
        if (drafts.length) prepareBank(s, drafts, actor.name)
        if (pairs.length) reconcile(s, pairs)
        description = 'Bankabgleich · ' + pairs.length + ' Zuordnungen · ' + drafts.length + ' Entwürfe'
        break
      }
      case 'reconcile':
        reconcile(s, a.rows)
        description = 'Bankabgleich · ' + a.rows.length + ' Zuordnungen'
        break
      case 'asset':
        check(!s.seals.some((x) => x.month === 12), 'Dezember ist bereits festgeschrieben.')
        check(
          acquisitions(s).some((e) => e.id === a.payload.entry),
          'Anschaffung fehlt oder bereits zugeordnet'
        )
        s.assets.push({ id: ref, ...a.payload })
        description = 'Anlage erfasst · ' + a.payload.name
        break
      case 'disposeWrittenOff': {
        const asset = get(assetRegister(s), a.id)
        check(
          asset.carried && !asset.plan.length && !asset.disposal,
          'Nur bereits im Vorjahr vollständig abgeschriebene Anlagen.'
        )
        check(
          journalDate(s, a.date) && !s.closed.includes(monthOf(a.date)) && !s.closed.includes(12),
          'Abgangsdatum oder Monatsabschluss prüfen.'
        )
        get(s.assets, a.id).disposal = { date: a.date, reason: a.reason }
        description = 'Anlagenabgang · ' + asset.name + ' · ' + a.date + ' · ' + a.reason
        break
      }
      case 'unregisterAsset': {
        check(!s.seals.some((x) => x.month === 12), 'Dezember ist bereits festgeschrieben.')
        const asset = get(s.assets, a.id)
        check(!asset.carried, 'Anlage aus dem Vorjahr')
        check(
          !get(assetRegister(s), a.id).posted &&
            !s.entries.some((e) => e.depreciation === a.id) &&
            !s.drafts.some((d) => d.depreciation === a.id),
          'Anlage hat bereits Abschreibungen'
        )
        s.assets = s.assets.filter((x) => x !== asset)
        description = 'Anlagenzuordnung gelöst · ' + asset.name
        break
      }
      case 'depreciate': {
        const asset = get(assetRegister(s), a.id)
        check(asset.canPropose, 'Abschreibung bereits erfasst, Monat gesperrt oder Betrag null')
        valid(s, asset.booking)
        s.drafts.push({
          id: id(),
          by: actor.name,
          depreciation: a.id,
          value: { type: 'booking', payload: asset.booking },
        })
        description = 'Abschreibung vorgeschlagen · ' + asset.name
        break
      }
      case 'match': {
        const r = get(s.bank, a.id),
          e = get(s.entries, a.entry)
        check(
          !s.drafts.some((d) => d.value.type === 'booking' && d.value.payload.bank === r.id),
          'Für diesen Umsatz liegt bereits ein Entwurf vor.'
        )
        check(
          !corrections(s).has(e.id) &&
            !r.entry &&
            e.date === r.date &&
            !s.bank.some((x) => x.entry === e.id) &&
            matches(r, e),
          'Zuordnung ungültig'
        )
        r.entry = e.id
        break
      }
      case 'undoPayment': {
        const i = get(s.invoices, a.id)
        if (i.paidBy === a.entry) {
          delete i.paidBy
          undoAllowance(s, i)
        } else {
          check(
            !i.paidBy && i.instalments?.at(-1) === a.entry,
            'Nur die letzte Zahlung kann gelöst werden'
          )
          i.instalments!.pop()
        }
        description = 'Zahlungszuordnung gelöst · ' + a.entry
        break
      }
      case 'undoMatch': {
        const row = get(s.bank, a.id)
        const entry = get(s.entries, a.entry)
        check(
          row.entry === entry.id && !entry.bank && !s.closed.includes(monthOf(row.date)),
          'Bankzuordnung kann nicht gelöst werden'
        )
        delete row.entry
        description = 'Bankzuordnung gelöst · ' + entry.id
        break
      }
      case 'settlePayment':
        description = settlePayment(s, get(s.invoices, a.id), get(s.entries, a.entry), a)
        break
      case 'cancelInvoice':
        description = cancelInvoice(s, get(s.invoices, a.id), a)
        break
      case 'partialPayment':
      case 'payment': {
        applyPayment(s, get(s.invoices, a.id), get(s.entries, a.entry), a.type === 'partialPayment')
        description = (a.type === 'payment' ? 'Zahlung' : 'Teilzahlung') + ' · ' + a.entry
        break
      }
      case 'remind':
        description = markNotice(s, get(s.invoices, a.id), actor.name, a.followUp)
        break
      case 'item':
        s.items.push({ id: ref, ...a.payload })
        break
      case 'documents': {
        const seen = new Set(s.documents.map((d) => d.hash))
        for (const doc of a.payload) {
          check(!seen.has(doc.hash), 'Datei existiert bereits · ' + doc.name)
          seen.add(doc.hash)
          s.documents.push({ id: id(), ...doc })
        }
        description = 'Belege gespeichert · ' + a.payload.length
        break
      }
      case 'verifyReceiptText': {
        const d = get(s.documents, a.id)
        const hash = textHash(a.text)
        check(d.verifiedTexts?.at(-1)?.hash !== hash, 'Dieser Belegtext ist bereits bestätigt.')
        d.verifiedTexts ??= []
        d.verifiedTexts.push({ revision: s.revision + 1, hash, text: a.text })
        description = 'Belegtext bestätigt · Fassung ' + d.verifiedTexts.length
        break
      }
      case 'document':
        check(!s.documents.some((d) => d.hash === a.payload.hash), 'Datei existiert bereits')
        s.documents.push({ id: ref, ...a.payload })
        break
      case 'link': {
        const entry = get(s.entries, a.id)
        get(s.documents, a.document)
        check(!reversalLinks(s).has(entry.id) && !entry.taxOf, 'Beleg beim Original ergänzen')
        check(!entry.document && !entry.proof, 'Bereits verknüpft')
        entry.document = a.document
        break
      }
      case 'reverseEntry': {
        const base = get(s.entries, a.id)
        const block = reversalBlock(s, base)
        if (block) throw Error(block)
        check(a.date >= base.date, 'Storno vor Originaldatum nicht möglich')
        const opposite = {
          date: a.date,
          text: 'Storno · ' + a.reason,
          cents: base.cents,
          debit: base.credit,
          credit: base.debit,
        }
        valid(s, opposite)
        if (base.bank) delete get(s.bank, base.bank).entry
        s.entries.push({ ...opposite, locked: false, id: id(), reversalOf: base.id })
        reopenDepreciation(s, base)
        if (base.split) {
          const tax = s.entries.find((e) => e.taxOf === base.id)
          check(tax, 'Steuerbuchung fehlt')
          s.entries.push({
            ...opposite,
            text: ('Storno · ' + tax.text).slice(0, 400),
            cents: tax.cents,
            debit: tax.credit,
            credit: tax.debit,
            locked: false,
            id: id(),
            reversalOf: tax.id,
          })
        }
        description = 'Storno · ' + a.reason
        break
      }
      case 'closeMonth':
      case 'finalizeMonth': {
        const status = monthStatus(s, a.month)
        const final = a.type === 'finalizeMonth'
        check(
          final ? status.canFinalize : status.canClose,
          'Monatsstatus, Buchungen und offene Vorgänge prüfen'
        )
        if (!status.closed) s.closed.push(a.month)
        if (final) {
          for (const e of s.entries) if (monthOf(e.date) === a.month) e.locked = true
          const seal = {
            format: 5 as const,
            month: a.month,
            id: ref,
            at,
            by: actor.name,
            previous: s.seals.at(-1)?.hash ?? '',
            revision: s.revision + 1,
          }
          s.sealHead = digest(s, seal)
          s.seals.push({ ...seal, hash: s.sealHead })
        }
        description = (final ? 'Festschreibung ' : 'Monat gesperrt ') + status.period
        break
      }
      case 'reopenMonth':
        check(
          s.closed.includes(a.month) && !s.seals.some((x) => x.month === a.month),
          'Nur vorläufig gesperrte Monate lassen sich öffnen'
        )
        description = 'Monat geöffnet ' + monthStatus(s, a.month).period
        s.closed = s.closed.filter((m) => m !== a.month)
        break
      default:
        throw Error('Aktion nicht unterstützt')
    }
  if (s.business && ['recordJob', 'removeJobItem', 'article', 'archiveArticle'].includes(a.type))
    check(businessIntact(s), 'Artikel oder Leistung im Lager verwendet. Bestand und Zuordnung prüfen.')
  // Issuing, settling and cancelling invoices can also post journal entries.
  if (fixed)
    check(
      JSON.stringify(s.entries) === JSON.stringify(state.entries) &&
        JSON.stringify(s.assets) === JSON.stringify(state.assets),
      'Der Abschluss ist festgestellt und schreibgeschützt.'
    )
  const assignments =
    a.type === 'linkProofs'
      ? a.rows
      : a.type === 'link'
        ? [{ entry: a.id, document: a.document }]
        : a.type === 'approve'
          ? s.entries
              .slice(state.entries.length)
              .flatMap((e) => (e.document ? [{ entry: e.id, document: e.document }] : []))
          : []
  const links = assignments.map((row) => ({ ...row, hash: get(s.documents, row.document).hash }))
  if (links.length) {
    const source = sourceRow(s)
    const entries = new Map(s.entries.map((e) => [e.id, e]))
    for (const link of links) {
      const fingerprint = documentHash(source(entries.get(link.entry)!))
      check(
        !fingerprint || fingerprint === link.hash,
        'Datei stimmt nicht mit dem hinterlegten Beleg-Prüfwert überein.'
      )
    }
  }
  s.log.push({
    ...(links.length ? { links } : {}),
    ...(journal.length ? { journal } : {}),
    ...(a.type === 'yearFile'
      ? { scope: { mandant: a.mandant, ...(a.closing?.id ? { closing: String(a.closing.id) } : {}) } }
      : {}),
    at,
    by: actor.name,
    role: actor.role,
    ...(actor.accessId ? { accessId: actor.accessId } : {}),
    action: description.trim().slice(0, 400).trim(),
    ref,
    revision: ++s.revision,
  })
  recordChanges(s, state)
  if (a.type === 'yearFile') schema.parse(s)
  return s
}
export interface Store {
  read(tenant: string): Promise<State | null>
  save(
    tenant: string,
    previous: number | null,
    s: State,
    source?: { tenant: string; revision: number }
  ): Promise<void>
}
export async function execute(store: Store, actor: Actor, revision: number, input: Action) {
  const s = await store.read(actor.tenant)
  check(s && s.revision === revision, 'Daten geändert – bitte aktualisieren')
  const next = change(s, input, actor)
  await store.save(actor.tenant, s.revision, next)
  return next
}
