import { ContactImport } from './contact-import.tsx'
import { discountRate } from '../../packages/invoices/pricing.ts'
import { Partners } from './partners.tsx'
import { useState } from 'react'
import { Plus, Users } from 'lucide-react'
import { Button, Panel, money } from '../../packages/ui/index.tsx'
import { sum, type State } from '../../packages/core/schema.ts'
import { remaining } from '../../packages/invoices/index.ts'
import { Address, readForm, errorText } from './letters.tsx'
import type { Save } from './forms.tsx'
type Contact = State['contacts'][number]
export function Contacts({
  s,
  save,
  approve,
  open,
  start,
}: {
  s: State
  save: Save
  approve: boolean
  open: (id: string) => void
  start?: (c: Contact) => void
}) {
  const [importing, load] = useState(false)
  const [supplier, setSupplier] = useState(false)
  const [edit, show] = useState<Contact | 'new'>(),
    [query, search] = useState(''),
    [kind, filter] = useState(''),
    [error, warn] = useState('')
  const original = edit === 'new' ? undefined : edit
  const visible = s.contacts
    .filter(
      (c) =>
        (kind === 'Archiv'
          ? c.archived
          : !c.archived && (!kind || c.kind === kind || c.kind === 'Beides')) &&
        [c.name, c.email, c.phone, c.address?.city, c.notes]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase())
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
  return (
    <div className="stack">
      <section>
        <div className="row">
          <h2>Kunden und Lieferanten</h2>
          {approve && importing && <ContactImport s={s} save={save} close={() => load(false)} />}
          <div className="tools">
            {approve && <Button onClick={() => load(true)}>CSV importieren</Button>}
            {approve && (
              <Button
                className="primary"
                onClick={() => {
                  warn('')
                  setSupplier(false)
                  show('new')
                }}
              >
                <Plus />
                Kontakt anlegen
              </Button>
            )}
          </div>
        </div>
        <p>
          Wähle einen Kontakt beim Erfassen einer Rechnung aus. So siehst du hier seine offenen Beträge.
        </p>
        <div className="tools">
          <input
            type="search"
            aria-label="Kontakt suchen"
            placeholder="Name, Ort oder E-Mail"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select aria-label="Kontaktart filtern" value={kind} onChange={(e) => filter(e.target.value)}>
            <option value="">Alle aktiven Kontakte</option>
            <option value="Kunde">Kunden</option>
            <option value="Lieferant">Lieferanten</option>
            <option>Archiv</option>
          </select>
        </div>
      </section>
      <Partners s={s} open={open} />
      {error && !edit && <p role="alert">{error}</p>}
      {!visible.length && (
        <section>
          <Users />
          <p>
            {s.contacts.length
              ? 'Keine Kontakte für diese Auswahl.'
              : 'Noch keine Kontakte in diesem Geschäftsjahr.'}
          </p>
        </section>
      )}
      <div className="company-grid">
        {visible.map((c) => {
          const items = s.invoices.filter((i) => i.contactId === c.id)
          const total = (dir: string) =>
            sum(items.filter((i) => i.direction === dir).map((i) => remaining(s, i)))
          return (
            <section className="stack" key={c.id}>
              <div>
                <span className="pill">{c.kind === 'Beides' ? 'Kunde und Lieferant' : c.kind}</span>
                <h2>{c.name}</h2>
                {c.address && (
                  <p>
                    {c.address.street} · {c.address.zip} {c.address.city}
                  </p>
                )}
                <small>{[c.email, c.phone].filter(Boolean).join(' · ')}</small>
                {c.discount && (
                  <small>
                    Kundenrabatt · {String(c.discount.bps / 100).replace('.', ',')} % auf Material
                    {c.discount.labor ? ' und Arbeitszeit' : ''}
                  </small>
                )}
                {c.notes && <p>{c.notes}</p>}
              </div>
              <div>
                <div className="row">
                  <span>Forderungen</span>
                  <b>{money(total('out'))}</b>
                </div>
                <div className="row">
                  <span>Verbindlichkeiten</span>
                  <b>{money(total('in'))}</b>
                </div>
              </div>
              <div className="tools">
                {start && !c.archived && <Button onClick={() => start(c)}>Posten erfassen</Button>}
                {approve && (
                  <>
                    <Button
                      onClick={() => {
                        warn('')
                        setSupplier(c.kind === 'Lieferant')
                        show(c)
                      }}
                    >
                      Bearbeiten
                    </Button>
                    <Button
                      onClick={() => {
                        warn('')
                        save({ type: 'archiveContact', id: c.id, archived: !c.archived }).catch((e) =>
                          warn(errorText(e))
                        )
                      }}
                    >
                      {c.archived ? 'Aktivieren' : 'Archivieren'}
                    </Button>
                  </>
                )}
              </div>
            </section>
          )
        })}
      </div>
      {edit && (
        <Panel
          title={original ? 'Kontakt bearbeiten' : 'Kontakt anlegen'}
          onClose={() => {
            warn('')
            show(undefined)
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const {
                name,
                kind,
                street,
                zip,
                city,
                email,
                phone,
                notes,
                discount,
                includeLabor,
                vatId,
                country,
                reference,
              } = readForm(e.currentTarget)
              warn('')
              try {
                if ((street || zip || city) && !(street && zip && city))
                  throw Error('Anschrift vollständig ausfüllen oder leer lassen.')
                const bps = discountRate(discount ?? '')
                await save({
                  type: 'contact',
                  id: original?.id,
                  payload: {
                    name,
                    discount: bps ? { bps, labor: includeLabor === 'on' } : undefined,
                    kind: kind as Contact['kind'],
                    address: street
                      ? {
                          street,
                          zip,
                          city,
                          ...(country?.trim() ? { country: country.trim().toUpperCase() } : {}),
                        }
                      : undefined,
                    vatId: vatId?.trim() || undefined,
                    buyerReference: reference?.trim() || undefined,
                    email,
                    phone,
                    notes,
                  },
                })
                show(undefined)
              } catch (e) {
                warn(errorText(e))
              }
            }}
          >
            <label>
              Name oder Firma
              <input required name="name" maxLength={120} defaultValue={original?.name} />
            </label>
            <label>
              Kontaktart
              <select
                name="kind"
                onChange={(e) => setSupplier(e.target.value === 'Lieferant')}
                defaultValue={original?.kind}
              >
                <option>Kunde</option>
                <option>Lieferant</option>
                <option value="Beides">Kunde und Lieferant</option>
              </select>
            </label>
            {!supplier && (
              <div className="stack note">
                <label>
                  Kundenrabatt (%)
                  <input
                    name="discount"
                    inputMode="decimal"
                    placeholder="0"
                    defaultValue={
                      original?.discount ? String(original.discount.bps / 100).replace('.', ',') : ''
                    }
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    name="includeLabor"
                    defaultChecked={original?.discount?.labor}
                  />
                  Auch auf Arbeitszeit anwenden
                </label>
                <small>
                  Gilt für neue Material- und Freitextpositionen in Angeboten und Kundenrechnungen.
                  Anfahrt ist ausgenommen.
                </small>
              </div>
            )}
            <Address optional country value={original?.address} />
            {!supplier && (
              <label>
                Käuferreferenz oder Leitweg-ID (optional)
                <input
                  name="reference"
                  maxLength={200}
                  defaultValue={original?.buyerReference}
                  placeholder="z. B. 04011000-1234512345-06"
                />
              </label>
            )}
            <label>
              USt-IdNr. (optional)
              <input
                name="vatId"
                maxLength={20}
                placeholder="z. B. ATU12345678"
                defaultValue={original?.vatId}
              />
            </label>
            <small>
              Pflicht auf Rechnungen mit Reverse Charge und innergemeinschaftlicher Lieferung.
            </small>
            <label>
              E-Mail
              <input type="email" name="email" maxLength={120} defaultValue={original?.email} />
            </label>
            <label>
              Telefon
              <input name="phone" maxLength={60} defaultValue={original?.phone} />
            </label>
            <label>
              Interne Notiz
              <textarea name="notes" maxLength={600} rows={3} defaultValue={original?.notes} />
            </label>
            {error && <p role="alert">{error}</p>}
            <Button type="submit" className="primary">
              Kontakt speichern
            </Button>
          </form>
        </Panel>
      )}
    </div>
  )
}
