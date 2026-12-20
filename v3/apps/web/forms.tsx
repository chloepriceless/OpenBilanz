import { suggestion } from '../../packages/documents/suggestions.ts'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { accountOptions } from '../../packages/accounting/index.ts'
import { AccountHelp, chosenRate, TaxChoice } from './booking-tax.tsx'
import { settings } from '../../packages/tax/ustva.ts'
import { suggest } from '../../packages/automation/index.ts'
import { parseBankFile } from '../../packages/banking/index.ts'
import { scan } from '../../packages/documents/index.ts'
import { check, cents, today, type State, type Row, type Action } from '../../packages/core/schema.ts'
import { Button } from '../../packages/ui/index.tsx'

export type Save = (a: Action) => Promise<void>
export const kinds = ['Buchung', 'Rechnung', 'Bankimport', 'Beleg', 'Regel', 'Position']
export function Form({
  kind,
  s,
  save,
  row,
  doc,
  initialMode,
}: {
  kind: string
  s: State
  save: Save
  row?: Row
  doc?: string
  initialMode: boolean
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [expert, setExpert] = useState(initialMode)
  const [income, setIncome] = useState(row?.incoming ?? false)
  const [files, setFiles] = useState<File[]>([]),
    [format, setFormat] = useState<'csv' | 'mt940' | 'camt' | 'ibkr'>('csv')
  const file = files[0]
  const document = s.documents.find((d) => d.id === doc)
  const hint = useMemo(() => (document ? suggestion(s, document) : undefined), [s, document])
  const initial = row ? suggest(s, row) : undefined
  const { register, handleSubmit, setValue, watch } = useForm<Record<string, string>>({
    shouldUnregister: true,
  })
  const position = watch('kind') || 'Vertrag'
  const input = (key: string, label: string, def = '', type = 'text', required = true) => (
    <label>
      {label}
      <input type={type} required={required} defaultValue={def} {...register(key)} />
    </label>
  )
  const select = (key: string, label: string, options: string[][], selected?: string) => (
    <label>
      {label}
      <select defaultValue={selected} {...register(key)}>
        {options.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )

  const date = () =>
    input(
      'date',
      'Datum',
      row?.date ??
        (hint?.date?.startsWith(s.year + '-') ? hint.date : hint ? '' : undefined) ??
        (today().startsWith(String(s.year)) ? today() : s.year + '-01-01'),
      'date'
    )
  const suggested = row?.cents ?? hint?.amount
  const price = () =>
    input('price', 'Betrag in EUR', suggested ? (suggested / 100).toFixed(2).replace('.', ',') : '')
  const options = accountOptions(s)
    .filter((a) => a?.nr && a.nr !== '9000')
    .map((a) => [a.nr, a.nr + ' · ' + a.name])
  const counters = options.filter(([n]) => n !== '1800')
  const small = settings(s).small
  const sales = small ? (s.year >= 2026 ? '4184' : '4185') : '4000'
  const account = initial
    ? income
      ? initial.credit
      : initial.debit
    : income
      ? sales
      : (hint?.account ?? '6815')
  const counter = watch('counter') || account
  const debit = expert
    ? watch('debit') || initial?.debit || hint?.account || '6815'
    : income
      ? '1800'
      : counter
  const credit = expert ? watch('credit') || initial?.credit || '1800' : income ? counter : '1800'
  async function send(f: Record<string, string>, event?: React.BaseSyntheticEvent) {
    setBusy(true)
    setError('')
    try {
      switch (kind) {
        case 'Buchung':
          await save({
            type: 'booking',
            payload: {
              date: f.date,
              text: f.text,
              cents: cents(f.price),
              debit: expert ? f.debit : income ? '1800' : f.counter,
              credit: expert ? f.credit : income ? f.counter : '1800',
              bank: row?.id,
              taxRate: event && chosenRate(event.target),
              document: f.document || undefined,
              receiptDate: f.receiptDate || undefined,
              receiptReference: f.receiptReference?.trim() || undefined,
            },
          })
          break
        case 'Position':
          await save({
            type: 'item',
            payload: {
              kind: f.kind as State['items'][number]['kind'],
              name: f.text,
              notes: f.notes,
              date: f.date,
              cents: cents(f.price),
              monthly: f.monthly === 'yes',
              end: f.end || undefined,
              bps: f.bps ? cents(f.bps) : undefined,
              current: f.current ? cents(f.current) : undefined,
            },
          })
          break
        case 'Beleg':
          check(file, 'Datei auswählen')
          if (files.length > 1) {
            check(
              files.length <= 10 && files.reduce((sum, x) => sum + x.size, 0) <= 5000000,
              'Bis zu 10 Dateien und insgesamt 5 MB wählen.'
            )
            const docs = []
            for (const f1 of files) docs.push(await scan(f1, f.ocr === 'yes'))
            await save({ type: 'documents', payload: docs })
            break
          }
          await save({
            type: 'document',
            payload: {
              ...(await scan(file, f.ocr === 'yes')),
              cents: f.price ? cents(f.price) : undefined,
            },
          })
          break
        case 'Bankimport': {
          check(file && file.size < 5000000, 'Datei bis 5 MB auswählen')
          const { rows, conflict } = parseBankFile(await file.arrayBuffer(), format, s.bank)
          if (
            conflict &&
            !window.confirm(
              'Möglicher Doppelimport am ' +
                conflict.date +
                '. Ein früherer Umsatz hat denselben Betrag, dieselbe Richtung und einen Zeichenfehler. ' +
                'Kontrolliere die betroffenen Zeilen am Originalauszug. Trotzdem zur Prüfung vorlegen?'
            )
          ) {
            setError('Import abgebrochen. Frühere Bankumsätze mit dem Originalauszug vergleichen.')
            return
          }
          await save({ type: 'bank', payload: rows })
          break
        }
      }
    } catch (e) {
      setError(
        e instanceof Error && e.name !== 'ZodError'
          ? e.message
          : 'Eingaben und Geschäftszeitraum prüfen.'
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={handleSubmit(send)}>
      {kind === 'Buchung' && (
        <>
          <div className="segments">
            <Button aria-pressed={!expert} onClick={() => setExpert(false)}>
              Einfach
            </Button>
            <Button aria-pressed={expert} onClick={() => setExpert(true)}>
              Soll / Haben
            </Button>
          </div>
          {initial?.invoice && (
            <p className="note">
              Offene Rechnung {initial.invoice} · Zahlung auf 1200 prüfen und nach Freigabe der Rechnung
              zuordnen.
            </p>
          )}
          {initial?.history && (
            <p className="note">
              Konto {initial.account} aus {initial.history} früheren Buchungen mit gleichem
              Verwendungszweck und gleicher Zahlungsrichtung. Bitte prüfen.
            </p>
          )}
          {initial?.rule && <p>Vorschlag aus der Regel „{initial.rule}“</p>}
          {!expert && !row && (
            <div className="segments">
              <Button
                aria-pressed={!income}
                onClick={() => {
                  setIncome(false)
                  setValue('counter', hint?.account ?? '6815')
                }}
              >
                Ausgabe
              </Button>
              <Button
                aria-pressed={income}
                onClick={() => {
                  setIncome(true)
                  setValue('counter', sales)
                }}
              >
                Einnahme
              </Button>
            </div>
          )}
          {hint && (
            <p className="note">
              {row
                ? 'Bankdatum und Betrag übernommen. Gegenkonto und Nachweis prüfen.'
                : 'Belegvorschlag · Bitte Betrag, Datum und Konten prüfen.'}{' '}
              {row
                ? ''
                : hint.rule
                  ? 'Regel „' + hint.rule + '“'
                  : 'Keine eindeutige Kontierungsregel.'}{' '}
              {hint.date && !hint.date.startsWith(s.year + '-')
                ? 'Datum liegt außerhalb dieses Geschäftsjahres.'
                : ''}
            </p>
          )}
          {input('text', 'Buchungstext', row?.text ?? document?.name)}
          <div className="pair">
            {date()}
            {price()}
          </div>
          {expert ? (
            <>
              {select('debit', 'Soll', options, initial?.debit || hint?.account || '6815')}
              {select('credit', 'Haben', options, initial?.credit || '1800')}
            </>
          ) : (
            <div key={String(income)}>
              {select('counter', 'Gegenkonto zu Bank 1800', counters, account)}
            </div>
          )}
          {!expert && income && !small && (
            <div className="tools">
              <Button onClick={() => setValue('counter', '4400')}>4400 · 19 %</Button>
              <Button onClick={() => setValue('counter', '4300')}>4300 · 7 %</Button>
              <Button onClick={() => setValue('counter', '1200')}>1200 · Forderung</Button>
            </div>
          )}
          {!small && (
            <TaxChoice
              key={debit + credit}
              debit={debit}
              credit={credit}
              price={watch('price') ?? ''}
            />
          )}
          <AccountHelp expert={expert} choose={setValue} />
          {select(
            'document',
            'Beleg',
            [['', 'Später zuordnen'], ...s.documents.map((d) => [d.id, d.name])],
            doc
          )}
          <div className="pair">
            {input('receiptDate', 'Belegdatum (optional)', hint?.date, 'date', false)}
            <label>
              Externe Belegnummer (optional)
              <input maxLength={120} defaultValue={hint?.reference} {...register('receiptReference')} />
            </label>
          </div>
          <small>Angaben am Original prüfen. Das Buchungsdatum bestimmt die Buchungsperiode.</small>
        </>
      )}
      {kind === 'Position' && (
        <>
          {select(
            'kind',
            'Art',
            [
              'Vertrag',
              'Darlehen',
              'Beteiligung',
              'Depot',
              'Immobilie',
              'Reisekosten',
              'Dividende',
              'Ausschüttung',
              'Fremdwährung',
            ].map((x) => [x, x])
          )}
          {input('text', 'Bezeichnung')}
          {date()}
          {price()}
          {position === 'Vertrag' && (
            <>
              <label className="check">
                <input type="checkbox" value="yes" {...register('monthly')} />
                Monatliche Ausgabe für die Planung
              </label>
              {input('end', 'Ende (optional)', '', 'date', false)}
            </>
          )}
          {position === 'Darlehen' && input('bps', 'Jahreszins in % (optional)', '', 'text', false)}
          {['Beteiligung', 'Depot', 'Immobilie', 'Fremdwährung'].includes(position) &&
            input('current', 'Aktueller Wert in EUR (optional)', '', 'text', false)}
          {input('notes', 'Notiz', '', 'text', false)}
          <p>Separates Verzeichnis ohne Auswirkung auf das Journal.</p>
        </>
      )}
      {kind === 'Bankimport' && (
        <>
          <label>
            Format
            <select value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
              <option value="csv">CSV · EUR</option>
              <option value="camt">CAMT.053 · EUR</option>
              <option value="mt940">MT940 · EUR</option>
              <option value="ibkr">IBKR Flex · EUR</option>
            </select>
          </label>
          <p>
            Nur EUR-Dateien verwenden. CSV mit Kopfzeile Datum;Text;Betrag oder
            Datum;Text;Betrag;Referenz. In jeder Zeile gleich viele Felder verwenden. Texte mit
            Semikolon in doppelte Anführungszeichen setzen. Datum im Format JJJJ-MM-TT, Ausgaben
            negativ.
          </p>
        </>
      )}
      {['Beleg', 'Bankimport'].includes(kind) && (
        <label className="drop">
          Datei auswählen · bis 5 MB
          <input
            required
            type="file"
            accept={
              kind === 'Beleg' ? 'image/png,image/jpeg,application/pdf' : '.csv,.xml,.sta,.txt,.mt940'
            }
            multiple={kind === 'Beleg'}
            disabled={busy}
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
          />
        </label>
      )}
      {kind === 'Beleg' && (
        <>
          {files.length <= 1 && input('price', 'Betrag für Zuordnung (optional)', '', 'text', false)}
          <small>
            {files.length} ausgewählt · Bis zu 10 Dateien mit insgesamt 5 MB. Bei einem Fehler wird die
            gesamte Auswahl verworfen.
          </small>
          <label className="check">
            <input type="checkbox" value="yes" defaultChecked {...register('ocr')} />
            Betrag und Datum lokal erkennen (PDF, PNG, JPEG)
          </label>
          <p>Der Beleg wird im gewählten Arbeitsbereich gespeichert.</p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <Button className="primary" type="submit" disabled={busy}>
        {busy
          ? 'Verarbeitung …'
          : ['Beleg', 'Position'].includes(kind)
            ? 'Speichern'
            : 'Zur Prüfung vorlegen'}
      </Button>
    </form>
  )
}
