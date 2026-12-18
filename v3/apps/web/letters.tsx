import { isSmallBusiness } from '../../packages/accounting/company.ts'
import { choices, paymentBasis, previewPosting } from '../../packages/invoices/postings.ts'
import { MailDraft } from './mail.tsx'
import { nextNumber } from '../../packages/invoices/sales.ts'
import { jobForInvoice } from '../../packages/invoices/jobs.ts'
import { useState, useEffect, useRef } from 'react'
import { FileDown, FileText, Image as ImageIcon, ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Panel, download, money, day } from '../../packages/ui/index.tsx'
import { action, check, today, type State } from '../../packages/core/schema.ts'
import type { Invoice, Line } from '../../packages/invoices/ledger.ts'
import { TaxFields } from './invoice-lines.tsx'
import { prepareLetter, dueDate, type Issue } from '../../packages/invoices/issue.ts'
import type { Save } from './forms.tsx'

type Paper = NonNullable<State['stationery']>
type Props = { s: State; save: Save }
export const readForm = (f: HTMLFormElement) =>
  Object.fromEntries(new FormData(f)) as Record<string, string>
export const errorText = (e: unknown) =>
  e instanceof Error && e.name !== 'ZodError' ? e.message : 'Bitte Eingaben und Feldlängen prüfen.'
// Address from a form. The country field is only part of forms that show it.
export const readAddress = (f: Record<string, string>) => ({
  street: f.street,
  zip: f.zip,
  city: f.city,
  ...(f.country?.trim() ? { country: f.country.trim().toUpperCase() } : {}),
})
export function Address({
  value,
  optional = false,
  country = false,
}: {
  value?: Paper['address']
  optional?: boolean
  country?: boolean
}) {
  return (
    <>
      <label>
        Straße und Hausnummer
        <input name="street" maxLength={120} required={!optional} defaultValue={value?.street} />
      </label>
      <div className="pair">
        <label>
          Postleitzahl
          <input name="zip" required={!optional} maxLength={16} defaultValue={value?.zip} />
        </label>
        <label>
          Stadt
          <input name="city" required={!optional} maxLength={120} defaultValue={value?.city} />
        </label>
      </div>
      {country && (
        <label>
          Land (ISO-Code)
          <input
            name="country"
            required={!optional}
            maxLength={2}
            pattern="[A-Za-z]{2}"
            placeholder="DE"
            defaultValue={value?.country ?? (optional ? '' : 'DE')}
          />
        </label>
      )}
    </>
  )
}
async function reduceLogo(file: File) {
  check(
    ['image/png', 'image/jpeg'].includes(file.type) && file.size <= 2000000,
    'PNG oder JPEG mit bis zu 2 MB auswählen.'
  )
  const image = await createImageBitmap(file)
  try {
    const c = document.createElement('canvas'),
      scale = Math.min(1, 370 / image.width, 150 / image.height)
    c.width = Math.max(1, Math.round(image.width * scale))
    c.height = Math.max(1, Math.round(image.height * scale))
    c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height)
    const data = c.toDataURL('image/png').split(',')[1]
    check(data.length <= 160000, 'Bitte ein kleineres Logo wählen.')
    return data
  } finally {
    image.close()
  }
}
export function Stationery({ s, save, close }: Props & { close: () => void }) {
  const base = s.stationery
  const [error, warn] = useState(''),
    [busy, wait] = useState(false),
    [logo, setLogo] = useState(base?.logo),
    [accent, tint] = useState(base?.accent ?? '#007565')
  return (
    <Panel title="Briefpapier" onClose={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const { street, zip, city, email, phone, tax, vatId, register, iban, footer } = readForm(
            e.currentTarget
          )
          wait(true)
          warn('')
          try {
            await save({
              type: 'stationery',
              payload: {
                address: { street, zip, city },
                email,
                phone,
                tax,
                vatId: vatId.trim() || undefined,
                register: register?.trim() || undefined,
                iban,
                footer,
                logo,
                accent,
              },
            })
            close()
          } catch (e) {
            warn(errorText(e))
          } finally {
            wait(false)
          }
        }}
      >
        <div className="paper-brand" style={{ borderTopColor: accent }}>
          <b>{s.company}</b>
          {logo ? <img alt="Firmenlogo" src={'data:image/png;base64,' + logo} /> : <ImageIcon />}
        </div>
        <div className="pair">
          <label>
            Akzentfarbe
            <input type="color" value={accent} onChange={(e) => tint(e.target.value)} />
          </label>
          <label>
            Logo (optional)
            <input
              type="file"
              accept="image/png,image/jpeg"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                warn('')
                wait(true)
                try {
                  setLogo(await reduceLogo(file))
                } catch (e) {
                  warn(errorText(e))
                } finally {
                  wait(false)
                }
              }}
            />
          </label>
        </div>
        {logo && <Button onClick={() => setLogo(undefined)}>Logo entfernen</Button>}
        <Address value={base?.address} />
        <label>
          Kontakt-E-Mail
          <input type="email" name="email" required maxLength={120} defaultValue={base?.email} />
        </label>
        <label>
          Telefon (optional)
          <input name="phone" maxLength={60} defaultValue={base?.phone} />
        </label>
        <label>
          {s.profile === 'solo' ? 'Steuernummer' : 'Steuernummer der Firma'}
          <input required name="tax" maxLength={120} defaultValue={base?.tax} />
        </label>
        <label>
          USt-IdNr. (optional)
          <input name="vatId" maxLength={20} defaultValue={base?.vatId} />
        </label>
        {s.profile !== 'solo' && (
          <label>
            Handelsregisternummer (optional)
            <input
              name="register"
              maxLength={120}
              placeholder="z. B. HRB 12345, Amtsgericht Hamburg"
              defaultValue={base?.register}
            />
          </label>
        )}
        <label>
          Zahlungskonto (IBAN)
          <input name="iban" maxLength={46} required defaultValue={base?.iban} />
        </label>
        <label>
          Fußzeile
          <textarea
            name="footer"
            rows={3}
            maxLength={260}
            placeholder={
              s.profile === 'solo'
                ? 'Weitere Angaben zum Betrieb'
                : 'Sitz, Registergericht, Registernummer, Geschäftsführung'
            }
            defaultValue={base?.footer}
          />
        </label>
        <small>
          Gilt für neue Angebote, Auftragsdokumente und Rechnungen. Stelle die Angaben vor der
          Ausstellung vollständig zusammen.{' '}
          {s.profile !== 'solo' &&
            'Prüfe insbesondere Rechtsform, Sitz, Registergericht und -nummer, alle Geschäftsführer und gegebenenfalls den Aufsichtsratsvorsitz (§ 35a GmbHG).'}
        </small>
        {error && <p role="alert">{error}</p>}
        <Button type="submit" className="primary" disabled={busy}>
          Briefpapier speichern
        </Button>
      </form>
    </Panel>
  )
}
export function PDFPreview({ data, ready }: { data: Uint8Array; ready: (ok: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [number, turn] = useState(1),
    [pages, count] = useState(0),
    [failed, fail] = useState(false)
  useEffect(() => {
    let live = true
    ready(false)
    ref.current?.replaceChildren()
    import('../../packages/documents/pdf.ts')
      .then((m) => m.renderPage(data.slice(), number))
      .then((r) => {
        if (live) {
          ref.current?.replaceChildren(r.canvas)
          count(r.pages)
          ready(true)
        }
      })
      .catch(() => {
        if (live) fail(true)
      })
    return () => {
      live = false
    }
  }, [data, number, ready])
  return (
    <div>
      {failed ? (
        <p role="alert">Vorschau konnte nicht geladen werden.</p>
      ) : (
        <div className="invoice-preview" ref={ref} />
      )}
      {pages > 1 && (
        <div className="row">
          <Button aria-label="Zurückblättern" disabled={number === 1} onClick={() => turn(number - 1)}>
            <ChevronLeft />
          </Button>
          <span>
            {number} / {pages}
          </span>
          <Button
            aria-label="Weiterblättern"
            disabled={number === pages}
            onClick={() => turn(number + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  )
}
export function PrintInvoice({
  s,
  i,
  save,
  setup,
  approve,
}: Props & { i: Invoice; setup: () => void; approve: boolean }) {
  const existing = s.letters.find((l) => l.invoice === i.id)
  const c = s.contacts.find((x) => x.id === i.contactId)
  const [open, show] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState(''),
    [rendered, ready] = useState(false),
    [preview, set] = useState<{
      data: Uint8Array
      issue: Issue
      revision: number
      posting: ReturnType<typeof previewPosting>
    }>(),
    [rateText, setRate] = useState(''),
    [tax, setTax] = useState<{ category?: Line['category']; exemption?: string }>({})
  const basis = paymentBasis(s)
  const codes = (Object.keys(choices) as (keyof typeof choices)[]).filter((code) =>
    i.lines ? i.lines.some((l) => l.category === code) : rateText === '0' && tax.category === code
  )
  // Series keep their due date. Otherwise the payment term starts on the invoice date.
  const end = s.year + '-12-31'
  const latest = i.slot && i.due < end ? i.due : end
  const date = i.slot?.date?.startsWith(s.year + '-')
    ? i.slot.date
    : today() <= latest && today().startsWith(s.year + '-')
      ? today()
      : latest
  const span = Math.round((Date.parse(i.due) - Date.parse(date)) / 86400000)
  const terms = span >= 0 && span <= 120 ? span : 14
  function close() {
    show(false)
    set(undefined)
    warn('')
  }
  function file(data: Uint8Array, number: string) {
    download(
      data.slice(),
      'Rechnung-' + number.replace(/[^\p{L}\p{N}_.-]+/gu, '-') + '.pdf',
      'application/pdf'
    )
  }
  if (existing)
    return (
      <div className="tools">
        <span className="pill">Ausgestellt · {day(existing.date)}</span>
        <Button
          disabled={busy}
          onClick={async () => {
            wait(true)
            warn('')
            try {
              file(
                await (await import('../../packages/invoices/pdf.ts')).makePDF(i, existing),
                existing.number
              )
            } catch (e) {
              warn(errorText(e))
            } finally {
              wait(false)
            }
          }}
        >
          <FileDown />
          Rechnungs-PDF laden
        </Button>
        {approve && (
          <MailDraft
            title={'Rechnung ' + existing.number}
            company={existing.company}
            email={c?.email}
            make={async () => (await import('../../packages/invoices/pdf.ts')).makePDF(i, existing)}
          />
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    )
  if (i.legacy) return <span className="pill">Original in den Jahresakten</span>
  if (!approve || i.priorPaid || i.paidBy || i.instalments?.length || i.due < s.year + '-01-01')
    return null
  return (
    <>
      <Button onClick={() => (s.stationery ? show(true) : setup())}>
        <FileText />
        {s.stationery ? 'Rechnungs-PDF erstellen' : 'Briefpapier einrichten'}
      </Button>
      {open && (
        <Panel
          title="Rechnung ausstellen"
          onClose={() => {
            if (!busy) close()
          }}
        >
          <div className="row">
            <b>{i.customer}</b>
            <b>{money(i.cents)}</b>
          </div>
          <small>
            {i.description} · {i.slot ? 'Fällig am ' + day(i.due) : 'Fälligkeit ab Rechnungsdatum'}
          </small>
          <form
            hidden={!!preview}
            style={preview ? { display: 'none' } : undefined}
            onSubmit={async (e) => {
              e.preventDefault()
              const form = readForm(e.currentTarget)
              const { date, service, number, rate, giro, terms, einvoice, reference } = form
              const free = !i.lines && rate === '0' && !isSmallBusiness(s)
              wait(true)
              warn('')
              try {
                const issue = action.parse({
                  type: 'issue',
                  manual: form.manual === 'on' || undefined,
                  revenue:
                    form.manual || basis
                      ? form.AE
                        ? { AE: form.AE }
                        : undefined
                      : codes.length
                        ? Object.fromEntries(codes.map((code) => [code, form[code] || undefined]))
                        : undefined,
                  giro: giro === 'on' || undefined,
                  einvoice: einvoice === 'on' || undefined,
                  id: i.id,
                  address: readAddress(form),
                  buyerReference: reference?.trim() || undefined,
                  number,
                  date,
                  service,
                  rate: rate ? Number(rate) : undefined,
                  terms: i.slot ? undefined : Number(terms),
                  category: free ? tax.category : undefined,
                  exemption: free ? tax.exemption?.trim() || undefined : undefined,
                }) as Issue
                const letter = prepareLetter(s, issue)
                const posting = previewPosting(s, i, letter, issue)
                const data = await (
                  await import('../../packages/invoices/pdf.ts')
                ).makePDF({ ...i, due: dueDate(i, issue) }, letter)
                set({ data, issue, posting, revision: s.revision })
              } catch (e) {
                warn(errorText(e))
              } finally {
                wait(false)
              }
            }}
          >
            <label>
              Rechnungsnummer
              <input
                required
                maxLength={60}
                name="number"
                defaultValue={i.number ?? nextNumber(s, 'invoice')}
                readOnly={!!i.number}
              />
            </label>
            <div className="pair">
              <label>
                Rechnungsdatum
                <input
                  type="date"
                  name="date"
                  required
                  min={s.year + '-01-01'}
                  max={latest}
                  defaultValue={date}
                />
              </label>
              <label>
                Leistungsdatum
                <input type="date" name="service" required defaultValue={date} />
              </label>
            </div>
            {!i.slot && (
              <label>
                Zahlungsziel in Tagen
                <input type="number" name="terms" min={0} max={120} required defaultValue={terms} />
              </label>
            )}
            {!i.lines && (
              <label>
                Umsatzsteuer in %
                <input
                  type="number"
                  min={0}
                  max={100}
                  name="rate"
                  readOnly={isSmallBusiness(s)}
                  defaultValue={isSmallBusiness(s) ? 0 : undefined}
                  onChange={(e) => setRate(e.target.value)}
                  required
                />
              </label>
            )}
            {!i.lines && !isSmallBusiness(s) && rateText === '0' && (
              <TaxFields category={tax.category} exemption={tax.exemption} change={setTax} />
            )}
            {codes
              .filter((code) => !basis || code === 'AE')
              .map((code) => (
                <label key={code}>
                  {code === 'AE'
                    ? 'Reverse Charge – Steuerfall (auch ohne Journalbuchung)'
                    : 'Erlöskonto für ' + code}
                  <select name={code} defaultValue="">
                    <option value="">Bitte auswählen</option>
                    {Object.entries(choices[code]).map(([nr, label]) => (
                      <option key={nr} value={nr}>
                        {nr} · {label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            {!basis && (
              <label className="check">
                <input type="checkbox" name="manual" />
                Ohne Journalbuchung ausstellen (bereits gebucht oder manuelle Buchung)
              </label>
            )}
            {(i.lines?.some((l) => l.category === 'K') || tax.category === 'K') && (
              <small>
                Warenbewegung ins übrige EU-Gebiet nachweisen, USt-IdNr. bestätigen lassen und
                Zusammenfassende Meldung prüfen. Die Formatprüfung genügt dafür nicht.
              </small>
            )}
            <label className="check">
              <input
                type="checkbox"
                name="einvoice"
                defaultChecked={
                  !!c?.email &&
                  !!s.stationery?.phone &&
                  !!(s.stationery?.vatId || s.stationery?.register)
                }
              />
              XRechnung (UBL) erzeugen und mit der Rechnung speichern
            </label>
            <small>
              {isSmallBusiness(s)
                ? 'Für Kleinunternehmer ist die Ausstellung einer E-Rechnung freiwillig (§ 34a UStDV).'
                : 'Für inländische B2B-Umsätze grundsätzlich ab 2027 bei mehr als 800.000 € Vorjahresumsatz, sonst ab 2028. Ausnahmen und Übergangsregeln prüfen.'}{' '}
              Braucht die E-Mail-Adresse des Kunden sowie Telefon und USt-IdNr. oder
              Handelsregisternummer im Briefpapier.
            </small>
            <label>
              Käuferreferenz oder Leitweg-ID (BT-10)
              <input
                name="reference"
                maxLength={200}
                defaultValue={c?.buyerReference ?? ''}
                placeholder={'Leer: ' + i.customer}
              />
            </label>
            <small>
              Öffentliche Auftraggeber verlangen ihre Leitweg-ID, sonst die vom Kunden genannte
              Referenz. Ohne Angabe steht der Kundenname in der XRechnung und in ihrem Storno.
            </small>
            <label className="check">
              <input type="checkbox" name="giro" />
              Überweisungs-QR-Code auf das PDF drucken
            </label>
            <small>
              Für deutsche IBAN. Der Code enthält Empfänger, IBAN, Gesamtbetrag und Rechnungsnummer. Vor
              dem Versand prüfen.
            </small>
            <h3>Empfängeranschrift</h3>
            <Address
              country
              value={
                s.quotes.find((q) => q.invoice === i.id || q.id === jobForInvoice(s, i.id)?.quoteId)
                  ?.address ?? c?.address
              }
            />
            <Button type="submit" disabled={busy}>
              PDF-Vorschau
            </Button>
          </form>
          {preview && (
            <>
              <PDFPreview data={preview.data} ready={ready} />
              {preview.posting.reason ? (
                <p className="note">
                  {preview.posting.reason} · Die Ausstellung erzeugt keine Journalbuchung. Bitte Buchung
                  und Zahlung separat prüfen.
                </p>
              ) : (
                <div className="block">
                  <b>Journal beim Ausstellen</b>
                  {preview.posting.bookings.map((b) => (
                    <div key={b.credit} className="row">
                      <span>{day(b.date)}</span>
                      <span>
                        {b.debit} an {b.credit}
                      </span>
                      <b>{money(b.cents)}</b>
                    </div>
                  ))}
                  <small>
                    Forderung {money(i.cents)} · Zahlung später vom Bankkonto an 1200 buchen.
                  </small>
                </div>
              )}
              <small>
                Entwurf · Prüfe Anschrift, Positionen, Beträge und Zahlungsdaten. Die Ausstellung
                speichert die Angaben im aktuellen Arbeitsbereich. Es wird keine E-Mail versendet.
              </small>
              <Button
                disabled={busy}
                onClick={() => {
                  set(undefined)
                  warn('')
                }}
              >
                Angaben ändern
              </Button>
              <Button
                disabled={busy || !rendered}
                className="primary"
                onClick={async () => {
                  wait(true)
                  warn('')
                  try {
                    check(preview.revision === s.revision, 'Stand geändert. Vorschau erneut erstellen.')
                    await save(preview.issue)
                    file(preview.data, preview.issue.number)
                    close()
                  } catch (e) {
                    warn(errorText(e))
                  } finally {
                    wait(false)
                  }
                }}
              >
                Ausstellen und PDF laden
              </Button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </Panel>
      )}
    </>
  )
}

// Stornorechnung: own number, reference to the original, full amount negative.
export function CancelInvoice({ s, i, save, approve }: Props & { i: Invoice; approve: boolean }) {
  const letter = s.letters.find((l) => l.invoice === i.id)
  const [busy, wait] = useState(false),
    [error, warn] = useState('')
  if (!letter) return null
  async function file() {
    wait(true)
    warn('')
    try {
      const { cancelPDF } = await import('../../packages/invoices/pdf.ts')
      download(
        (await cancelPDF(i, letter!)).slice(),
        'Stornorechnung-' + i.cancelled!.number.replace(/[^\p{L}\p{N}_.-]+/gu, '-') + '.pdf',
        'application/pdf'
      )
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  if (i.cancelled)
    return (
      <div className="tools">
        <span className="pill">
          Storniert · {i.cancelled.number} · {day(i.cancelled.date)}
        </span>
        <Button disabled={busy} onClick={file}>
          <FileDown />
          Stornorechnung laden
        </Button>
        {error && <p role="alert">{error}</p>}
      </div>
    )
  if (!approve || i.paidBy || i.priorPaid || i.instalments?.length) return null
  const date = today().startsWith(s.year + '-') && today() >= letter.date ? today() : letter.date
  return (
    <details>
      <summary>Rechnung stornieren</summary>
      <p>
        Die Stornorechnung erhält eine eigene Nummer, verweist auf {letter.number} und hebt den gesamten
        Betrag auf. Die ausgestellte Rechnung bleibt unverändert erhalten.
        {i.journal
          ? ' Das Journal erhält die Gegenbuchungen am Stornodatum.'
          : ' Bitte das Journal separat prüfen. Es erfolgt keine automatische Gegenbuchung.'}
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const { number, date, reason } = readForm(e.currentTarget)
          wait(true)
          warn('')
          try {
            await save({ type: 'cancelInvoice', id: i.id, number, date, reason })
          } catch (e) {
            warn(errorText(e))
          } finally {
            wait(false)
          }
        }}
      >
        <div className="pair">
          <label>
            Nummer der Stornorechnung
            <input required maxLength={60} name="number" defaultValue={nextNumber(s, 'invoice')} />
          </label>
          <label>
            Stornodatum
            <input
              type="date"
              name="date"
              required
              min={letter.date}
              max={s.year + '-12-31'}
              defaultValue={date}
            />
          </label>
        </div>
        <label>
          Grund
          <input required maxLength={180} name="reason" placeholder="z. B. Auftrag entfallen" />
        </label>
        {error && <p role="alert">{error}</p>}
        <Button type="submit" disabled={busy}>
          Stornorechnung ausstellen
        </Button>
      </form>
    </details>
  )
}
