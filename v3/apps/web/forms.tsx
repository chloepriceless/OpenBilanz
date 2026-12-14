import { suggestion } from '../../packages/documents/suggestions.ts'
import { LineEditor, newLine, parseLines } from './invoice-lines.tsx'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { accounts } from '../../packages/accounting/index.ts'
import { suggest } from '../../packages/automation/index.ts'
import { parseBank } from '../../packages/banking/index.ts'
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
  const [lines, setLines] = useState<ReturnType<typeof newLine>[]>([])
  const [income, setIncome] = useState(row?.incoming ?? false)
  const [file, setFile] = useState<File>(),
    [format, setFormat] = useState<'csv' | 'mt940' | 'camt' | 'ibkr'>('csv')
  const document = s.documents.find((d) => d.id === doc)
  const hint = document ? suggestion(s, document) : undefined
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
  const options = accounts.map((a) => [a.nr, a.nr + ' · ' + a.name])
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
  const account = initial
    ? income
      ? initial.credit
      : initial.debit
    : income
      ? '4000'
      : (hint?.account ?? '6815')
  async function send(f: Record<string, string>) {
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
              document: f.document || undefined,
            },
          })
          break
        case 'Rechnung': {
          const result = parseLines(lines)
          check(!lines.length || result, 'Bitte alle Positionen und Mengen prüfen.')
          await save({
            type: 'invoice',
            payload: {
              direction: f.direction === 'in' ? 'in' : 'out',
              customer: f.customer,
              description: f.text,
              number: f.number?.trim() || undefined,
              lines: result?.items,
              cents: result?.gross ?? cents(f.price),
              due: f.date,
            },
          })
          break
        }
        case 'Regel':
          await save({
            type: 'rule',
            payload: { contains: f.text, maxCents: cents(f.price), account: f.counter },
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
          await save({
            type: 'document',
            payload: {
              ...(await scan(file, f.ocr === 'yes')),
              cents: f.price ? cents(f.price) : undefined,
            },
          })
          break
        case 'Bankimport':
          check(file && file.size < 5000000, 'Datei bis 5 MB auswählen')
          await save({ type: 'bank', payload: parseBank(await file.text(), format) })
          break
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
                  setValue('counter', '4000')
                }}
              >
                Einnahme
              </Button>
            </div>
          )}
          {hint && (
            <p className="note">
              Belegvorschlag · Bitte Betrag, Datum und Konten prüfen.{' '}
              {hint.rule ? 'Regel „' + hint.rule + '“' : 'Keine eindeutige Kontierungsregel.'}{' '}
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
              {select(
                'counter',
                'Gegenkonto zu Bank 1800',
                options.filter(([n]) => n !== '1800'),
                account
              )}
            </div>
          )}
          {select(
            'document',
            'Beleg',
            [['', 'Später zuordnen'], ...s.documents.map((d) => [d.id, d.name])],
            doc
          )}
        </>
      )}
      {kind === 'Rechnung' && (
        <>
          {select('direction', 'Offener Posten', [
            ['out', 'Forderung'],
            ['in', 'Verbindlichkeit'],
          ])}
          {input('customer', 'Geschäftspartner')}
          {input('number', 'Rechnungsnummer (optional)', '', 'text', false)}
          {input('text', 'Leistung oder Referenz')}
          <LineEditor lines={lines} change={setLines} />
          {!lines.length && price()}
          {input('date', 'Fällig am', today(), 'date')}
          <p>Erfasst einen offenen Posten. Es wird keine Rechnung versandt oder verbucht.</p>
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
      {kind === 'Regel' && (
        <>
          {input('text', 'Banktext enthält')}
          {select('counter', 'Gegenkonto', options, '6805')}
          {input('price', 'Maximalbetrag in EUR')}
          <p>Die Regel schlägt ein Konto vor. Du prüfst jeden Entwurf.</p>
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
            Nur EUR-Dateien verwenden. CSV mit Kopfzeile, z. B. Datum;Text;Betrag;Referenz. Datum im
            Format JJJJ-MM-TT, Ausgaben negativ.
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
            onChange={(e) => setFile(e.target.files?.[0])}
          />
        </label>
      )}
      {kind === 'Beleg' && (
        <>
          {input('price', 'Betrag für Zuordnung (optional)', '', 'text', false)}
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
