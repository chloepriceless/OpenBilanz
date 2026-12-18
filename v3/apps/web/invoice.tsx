import { isSmallBusiness } from '../../packages/accounting/company.ts'
import { accountNumber } from '../../packages/invoices/giro.ts'
import { unitEUR, lineLabel } from '../../packages/invoices/ledger.ts'
import { useState } from 'react'
import { Button, download } from '../../packages/ui/index.tsx'
import { today, cents, check, type State } from '../../packages/core/schema.ts'
import { linesFor } from '../../packages/invoices/issue.ts'
import legacy from '../../packages/fachlogik/index.cjs'
import { xrechnung } from '../../packages/invoices/xrechnung.ts'
import { FileCode } from 'lucide-react'
const safe = (n: string) => n.replace(/[^\p{L}\p{N}_.-]+/gu, '-')
// XRechnung of an issued invoice: the stored file, or for older letters a new copy from the frozen letter.
export function EInvoice({ s, i }: { s: State; i: State['invoices'][number] }) {
  const letter = s.letters.find((l) => l.invoice === i.id)
  const [error, warn] = useState('')
  if (!letter) return null
  const email = letter.buyerEmail ?? s.contacts.find((c) => c.id === i.contactId)?.email
  function file(make: () => string, name: string) {
    try {
      download(make(), name + '.xml', 'application/xml')
      warn('')
    } catch (e) {
      warn(e instanceof Error ? e.message : 'XRechnung prüfen')
    }
  }
  return (
    <div className="tools">
      <Button
        onClick={() =>
          file(
            () => letter.einvoice ?? xrechnung(i, letter, { email }),
            'XRechnung-' + safe(letter.number)
          )
        }
      >
        <FileCode />
        {letter.einvoice ? 'XRechnung laden' : 'XRechnung erzeugen'}
      </Button>
      {i.cancelled && (
        <Button
          onClick={() =>
            file(
              () => i.cancelled!.einvoice ?? xrechnung(i, letter, { email, cancel: i.cancelled }),
              'XRechnung-Storno-' + safe(i.cancelled!.number)
            )
          }
        >
          <FileCode />
          Storno als XRechnung
        </Button>
      )}
      {!letter.einvoice && (
        <small>
          Bei Ausstellung nicht gespeichert. Die Datei entsteht aus der ausgestellten Rechnung.
        </small>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
export function InvoiceExport({ s, i }: { s: State; i: State['invoices'][number] }) {
  const letter = s.letters.find((l) => l.invoice === i.id)
  const paper = letter?.stationery ?? s.stationery
  const contact = s.contacts.find((c) => c.id === i.contactId)
  const address = letter?.address ?? contact?.address
  const defaults: Record<string, string | number | undefined> = {
    number: letter?.number ?? i.number,
    date: letter?.date ?? i.slot?.date ?? today(),
    service: letter?.service ?? i.slot?.date,
    street: paper?.address.street,
    zip: paper?.address.zip,
    city: paper?.address.city,
    phone: paper?.phone,
    email: paper?.email,
    iban: paper?.iban,
    tax: paper?.tax,
    clientStreet: address?.street,
    clientZip: address?.zip,
    clientCity: address?.city,
    clientEmail: contact?.email,
    rate: letter?.rate,
    net:
      letter && !i.lines
        ? String(linesFor(i, letter.rate)[0].unitCents / 100).replace('.', ',')
        : undefined,
  }
  const [error, warn] = useState('')
  return (
    <details>
      <summary>Rechnungsentwurf als UBL-XML</summary>
      <p>
        Beträge in EUR. Bitte prüfe den Entwurf vor der Weiterverwendung. Änderungen in diesem Formular
        gelten nur für die XML-Datei.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          try {
            const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
            if (letter)
              for (const [k, v] of Object.entries(defaults))
                if (v !== undefined && k !== 'clientEmail') f[k] = String(v)
            const small = letter ? !!letter.small : isSmallBusiness(s)
            const iban = accountNumber(f.iban)
            check(iban, 'IBAN prüfen.')
            const own = {
              name: letter?.company ?? s.company,
              strasse: f.street,
              plz: f.zip,
              ort: f.city,
              land: 'DE',
              stNr: f.tax,
              email: f.email,
              telefon: f.phone,
              ansprechpartner: f.name,
              bank: { iban },
            }
            const inv = {
              nummer: f.number,
              datum: f.date,
              leistungsdatum: f.service,
              art: 'RECHNUNG',
              faelligkeit: i.due,
              leitwegId: f.ref,
              kundeSnapshot: {
                name: letter?.recipient ?? i.customer,
                strasse: f.clientStreet,
                plz: f.clientZip,
                ort: f.clientCity,
                email: f.clientEmail,
                land: 'DE',
              },
              positionen: i.lines?.map((l) => ({
                bezeichnung: lineLabel(l),
                menge: l.quantity,
                einheit: l.measure ?? 'C62',
                einzelpreis: unitEUR(l),
                ustSatz: l.rate,
              })) ?? [
                {
                  bezeichnung: i.description,
                  menge: 1,
                  einheit: 'C62',
                  einzelpreis: cents(f.net) / 100,
                  ustSatz: Number(f.rate),
                },
              ],
              besonderheit: small ? 'KLEINUNTERNEHMER_19' : 'NORMAL',
            }
            check(
              !small || inv.positionen.every((l) => l.ustSatz === 0),
              'Kleinunternehmer · Steuersatz prüfen.'
            )
            const validation = legacy.ubl.pruefe(inv, own)
            check(validation.ok, validation.fehler.join(' · '))
            check(
              Math.round(100 * legacy.ubl.summen(inv).brutto) === i.cents,
              'Bruttobetrag stimmt nicht mit der Rechnungssumme überein.'
            )
            download(legacy.ubl.render(inv, own), 'Entwurf-' + f.number + '.xml', 'application/xml')
            warn('')
          } catch (e) {
            warn(e instanceof Error && e.name !== 'ZodError' ? e.message : 'Eingaben prüfen')
          }
        }}
      >
        <div className="pair">
          {[
            ['number', 'Nummer'],
            ['date', 'Rechnungsdatum'],
            ['service', 'Leistungsdatum'],
            ['net', 'Nettobetrag in EUR'],
            ['rate', 'USt in %'],
            ['ref', 'Kundenreferenz'],
            ['street', 'Eigene Straße'],
            ['zip', 'PLZ'],
            ['city', 'Ort'],
            ['name', 'Ansprechpartner'],
            ['phone', 'Telefon'],
            ['email', 'E-Mail'],
            ['iban', 'IBAN'],
            ['tax', 'Steuernummer'],
            ['clientStreet', 'Kundenanschrift'],
            ['clientZip', 'PLZ Kunde'],
            ['clientCity', 'Ort Kunde'],
            ['clientEmail', 'E-Mail Kunde'],
          ]
            .filter(([key]) => !i.lines || !['net', 'rate'].includes(key))
            .map(([key, title]) => (
              <label key={key}>
                {title}
                <input
                  required
                  name={key}
                  type={
                    ['date', 'service'].includes(key)
                      ? 'date'
                      : key.toLowerCase().includes('email')
                        ? 'email'
                        : key === 'rate'
                          ? 'number'
                          : 'text'
                  }
                  min={key === 'rate' ? 0 : undefined}
                  max={key === 'rate' ? 100 : undefined}
                  readOnly={
                    (key === 'number' && !!i.number) ||
                    (!!letter && defaults[key] !== undefined && key !== 'clientEmail')
                  }
                  defaultValue={defaults[key] ?? ''}
                />
              </label>
            ))}
        </div>
        {error && <p role="alert">{error}</p>}
        <Button type="submit">Entwurf herunterladen</Button>
      </form>
    </details>
  )
}
