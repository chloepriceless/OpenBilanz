import { Preview } from './preview.tsx'
import { useEffect, useState } from 'react'
import { Button, download, money, day } from '../../packages/ui/index.tsx'
import { cents, check, type State } from '../../packages/core/schema.ts'
import type { Intake, Queue, Receipt } from '../../packages/vault/intake.ts'
import { readMail, receiptFile } from '../../packages/documents/incoming.ts'
import { billFields, recognize } from '../../packages/documents/bill.ts'
import { proposalText } from '../../packages/documents/suggestions.ts'
import type { Save } from './forms.tsx'

function origin(doc: Receipt) {
  const info = doc.source
  return [info?.via, info?.paperlessId && '#' + info.paperlessId, info?.sender, info?.subject]
    .filter(Boolean)
    .join(' · ')
}
export function IncomingInvoice({
  s,
  d,
  save,
}: {
  s: State
  d: State['documents'][number]
  save: Save
}) {
  const source = proposalText(d)
  const [text, set] = useState(source ?? ''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const fields = billFields(text)
  const draft = s.drafts.find((x) => x.value.type === 'invoice' && x.value.payload.receipt === d.id)
  const invoice = s.invoices.find((x) => x.receipt === d.id)
  const contacts = s.contacts.filter((c) => !c.archived && c.kind !== 'Kunde')
  const matched = contacts.filter((c) => text.toLowerCase().includes(c.name.toLowerCase()))
  const supplier = fields.supplier || (matched.length === 1 ? matched[0].name : '')
  if (draft || invoice)
    return (
      <p className="note">
        {draft
          ? 'Rechnungsentwurf im Posteingang'
          : 'Eingangsrechnung · ' + invoice?.customer + ' · ' + invoice?.number}
      </p>
    )
  return (
    <details className="incoming">
      <summary>Eingangsrechnung vorbereiten</summary>
      <p>
        Übernimm den offenen Betrag als Verbindlichkeit. Eine Buchung oder Zahlung wird dabei nicht
        ausgelöst. „Text erkennen“ füllt hier nur das Formular aus. Einen geprüften Volltext kannst du
        im Belegarchiv bestätigen.
      </p>
      {source === undefined && (
        <p>Der bestätigte Text überschreitet 20.000 Zeichen. Angaben bitte am Original erfassen.</p>
      )}
      {source !== undefined && !text && (
        <Button
          disabled={busy}
          onClick={async () => {
            wait(true)
            fail('')
            try {
              set((await recognize(d)).text)
            } catch {
              fail('Erkennung fehlgeschlagen. Angaben manuell ergänzen.')
            } finally {
              wait(false)
            }
          }}
        >
          Text erkennen
        </Button>
      )}
      {fields.blocked ? (
        <p role="alert">Gutschrift, anderer Dokumenttyp oder Fremdwährung. Bitte separat prüfen.</p>
      ) : (
        <form
          key={text.slice(0, 80)}
          onSubmit={async (e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const field = (k: string) => String(data.get(k) ?? '').trim()
            const customer = field('customer'),
              contact = contacts.filter((c) => c.name === customer)
            wait(true)
            fail('')
            try {
              await save({
                type: 'invoice',
                payload: {
                  direction: 'in',
                  receipt: d.id,
                  customer,
                  contactId: contact.length === 1 ? contact[0].id : undefined,
                  number: field('number'),
                  description: field('note'),
                  due: field('due'),
                  cents: cents(field('amount')),
                },
              })
            } catch (e) {
              fail(e instanceof Error && e.name === 'Error' ? e.message : 'Rechnungsangaben prüfen.')
            } finally {
              wait(false)
            }
          }}
        >
          {fields.date && <small>Belegdatum · {day(fields.date)}</small>}
          <label>
            Lieferant
            <input
              list="bill-suppliers"
              name="customer"
              defaultValue={supplier}
              required
              maxLength={400}
            />
            <datalist id="bill-suppliers">
              {contacts.map((c) => (
                <option key={c.id}>{c.name}</option>
              ))}
            </datalist>
          </label>
          <label>
            Rechnungsnummer
            <input name="number" defaultValue={fields.number} maxLength={60} required />
          </label>
          <label>
            Verwendungszweck
            <input name="note" defaultValue={d.name} maxLength={400} required />
          </label>
          <div className="statement-grid">
            <label>
              Offener Betrag in EUR
              <input
                name="amount"
                inputMode="decimal"
                defaultValue={fields.amount ? (fields.amount / 100).toFixed(2).replace('.', ',') : ''}
                required
              />
            </label>
            <label>
              Fällig am
              <input type="date" name="due" defaultValue={fields.due} required />
            </label>
          </div>
          <Button disabled={busy} type="submit">
            Verbindlichkeit zur Prüfung einreichen
          </Button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  )
}

type Candidate = { doc: Receipt; id?: string; notice?: string }
export function ReceiptInbox({ s, save, intake }: { s: State; save: Save; intake?: Intake }) {
  const [queue, show] = useState<Queue>(),
    [open, toggle] = useState(false),
    [busy, wait] = useState(false),
    [message, notify] = useState('')
  useEffect(() => {
    if (queue) window.dispatchEvent(new CustomEvent('ob-inbox', { detail: queue.items.length }))
  }, [queue])
  const [preview, setPreview] = useState<Record<string, boolean>>({})
  const [batch, set] = useState<Candidate[]>([])
  const [error, warn] = useState('')
  const [ocr, detect] = useState(true)
  const [config, hold] = useState<string>()
  const [paperless, optional] = useState(false),
    [mail, email] = useState(true),
    [all, allowAll] = useState(false)
  useEffect(() => {
    if (!intake) return
    let active = true
    intake
      .list()
      .then((r) => {
        if (active) show(r)
      })
      .catch(() => {
        if (active) warn('Eingang nicht verfügbar. Bitte erneut abrufen.')
      })
    return () => {
      active = false
    }
  }, [intake])
  async function run(task: () => Promise<void>) {
    wait(true)
    warn('')
    notify('')
    try {
      await task()
    } catch (e) {
      warn(
        e instanceof Error && e.name === 'Error'
          ? e.message
          : 'Import fehlgeschlagen. Zugang, Datei und Verbindung prüfen.'
      )
    } finally {
      wait(false)
    }
  }
  async function review(doc: Receipt, id?: string) {
    if (!ocr && doc.mime !== 'application/xml') return { doc, id }
    try {
      return { doc: await recognize(doc), id }
    } catch {
      return { doc, id, notice: 'Erkennung fehlgeschlagen. Original vor Übernahme prüfen.' }
    }
  }
  async function local(file: File) {
    check(file.size <= 12000000, 'Datei zu groß.')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const single = receiptFile(bytes, file.name, { via: 'Datei' })
    check(single || /\.eml$/i.test(file.name), 'Dateiformat oder Größe prüfen.')
    const result = single ? { documents: [single], skipped: 0 } : await readMail(bytes, 'EML')
    check(result.documents.length, 'Keine unterstützten Rechnungsanhänge gefunden.')
    const next: Candidate[] = []
    for (const doc of result.documents)
      if (!next.some((r) => r.doc.hash === doc.hash)) next.push(await review(doc))
    set(next)
    if (result.skipped) notify(result.skipped + ' nicht unterstützte Anhänge übersprungen.')
  }
  const count = queue?.items.length ?? 0
  return (
    <section className="incoming stack">
      <div className="row">
        <div>
          <h2>Rechnungseingang</h2>
          <small>
            {count
              ? count + ' verschlüsselte Zustellungen zur Prüfung'
              : 'E-Mail, PDF, Bild oder E-Rechnung'}
          </small>
        </div>
        <Button aria-expanded={open} onClick={() => toggle(!open)}>
          {open ? 'Eingang schließen' : 'Eingang öffnen'}
        </Button>
      </div>
      {open && (
        <>
          <label className="check">
            <input type="checkbox" checked={ocr} onChange={(e) => detect(e.target.checked)} />
            Text auf diesem Gerät erkennen
          </label>
          <label>
            E-Mail oder Rechnung auswählen
            <input
              type="file"
              disabled={busy}
              accept=".eml,.xml,.pdf,.png,.jpg,.jpeg"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file)
                  run(async () => {
                    set([])
                    await local(file)
                  })
              }}
            />
          </label>
          <small>
            EML bis 12 MB · PDF und Bilder bis 5 MB · XML bis 1 MB. Absender und Beträge am Original
            prüfen.
          </small>
          {batch.map(({ doc, id, notice }) => {
            const fields = billFields(doc.text),
              exists = s.documents.some((d) => d.hash === doc.hash)
            return (
              <div key={doc.hash} className="block">
                <b>{doc.name}</b>
                <small>{origin(doc)}</small>
                <p>
                  {[
                    fields.supplier,
                    fields.number,
                    fields.date && day(fields.date),
                    fields.amount && money(fields.amount),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {fields.blocked && <p>Dokumenttyp und Währung separat prüfen.</p>}
                {notice && <p>{notice}</p>}
                {doc.text && (
                  <details>
                    <summary>Erkannte Angaben</summary>
                    <pre>{doc.text}</pre>
                  </details>
                )}
                <details
                  onToggle={(e) => {
                    const open = e.currentTarget.open
                    setPreview((old) => ({ ...old, [doc.hash]: open }))
                  }}
                >
                  <summary>Original prüfen</summary>
                  {preview[doc.hash] && <Preview d={doc} />}
                </details>
                {exists && <small>Identisches Original bereits im Archiv.</small>}
                <Button
                  disabled={busy || (exists && !id)}
                  onClick={() =>
                    run(async () => {
                      if (!exists) await save({ type: 'document', payload: doc })
                      if (id && intake && queue?.channel) {
                        await intake.remove(queue.channel, id)
                        show(await intake.list())
                      }
                      set(batch.filter((b) => b.doc.hash !== doc.hash))
                    })
                  }
                >
                  {exists ? 'Duplikat erledigen' : 'Als Beleg übernehmen'}
                </Button>
              </div>
            )
          })}
          {intake ? (
            <div className="stack">
              <div className="tools">
                <Button disabled={busy} onClick={() => run(async () => show(await intake.list()))}>
                  Eingang aktualisieren
                </Button>
                <small>{queue?.active ? 'Dienst gekoppelt' : 'Kein aktiver Dienst'}</small>
              </div>
              {queue?.items.map((item, i) => (
                <div className="row" key={item.id}>
                  <span>
                    Sendung {i + 1} · {new Date(item.created).toLocaleString('de-DE')}
                  </span>
                  <div className="tools">
                    <Button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          set([])
                          const doc = await intake.read(queue.channel!, item.id)
                          set([await review(doc, item.id)])
                        })
                      }
                    >
                      Entschlüsseln
                    </Button>
                    <Button
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            'Diese verschlüsselte Zustellung aus der Warteschlange entfernen? Die Quelle bleibt unverändert.'
                          )
                        )
                          run(async () => {
                            await intake.remove(queue.channel!, item.id)
                            set([])
                            show(await intake.list())
                          })
                      }}
                    >
                      Verwerfen
                    </Button>
                  </div>
                </div>
              ))}
              <details>
                <summary>IMAP einrichten · Paperless-ngx optional</summary>
                <p>
                  Installiere den Abrufdienst auf deinem Rechner oder NAS. Hinterlege dort deine
                  Postfächer und optional eine vorhandene Paperless-Instanz. Eine Zieldatei gilt für{' '}
                  {s.company} · {s.year}.
                </p>
                <a
                  className="underline"
                  target="_blank"
                  rel="noreferrer"
                  href="https://github.com/chloepriceless/OpenBilanz/blob/main/v3/RECHNUNGSEINGANG.md"
                >
                  Anleitung für Rechner und Docker
                </a>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const form = new FormData(e.currentTarget)
                    const read = (k: string) => String(form.get(k) ?? '').trim()
                    const since = read('since')
                    const sources = []
                    if (mail)
                      sources.push({
                        type: 'imap',
                        host: read('host'),
                        user: read('user'),
                        folder: read('folder'),
                        passwordEnv: 'OB_IMAP_PASS',
                        since,
                        senders: all
                          ? '*'
                          : read('senders')
                              .split(',')
                              .map((x) => x.trim())
                              .filter(Boolean),
                        archive: form.has('archive'),
                      })
                    if (paperless)
                      sources.push({
                        type: 'paperless',
                        url: read('url'),
                        tag: Number(read('tag')),
                        tokenEnv: 'OB_PAPERLESS_TOKEN',
                        since,
                      })
                    download(
                      JSON.stringify({ minutes: Number(read('minutes')), sources }, null, 2),
                      'quellen.json'
                    )
                  }}
                >
                  <h3>Quellen lokal vorbereiten</h3>
                  <div className="statement-grid">
                    <label>
                      Beginn des Abrufs
                      <input name="since" type="date" defaultValue={s.year + '-01-01'} required />
                    </label>
                    <label>
                      Intervall in Minuten
                      <input
                        type="number"
                        min="5"
                        max="1440"
                        name="minutes"
                        defaultValue="15"
                        required
                      />
                    </label>
                  </div>
                  <label className="check">
                    <input type="checkbox" checked={mail} onChange={(e) => email(e.target.checked)} />
                    Eigenes IMAP-Postfach
                  </label>
                  {mail && (
                    <div className="statement-grid">
                      <label>
                        IMAP-Server
                        <input
                          name="host"
                          placeholder="imap.example.org"
                          pattern="[A-Za-z0-9.\-]+"
                          required
                        />
                      </label>
                      <label>
                        Benutzername
                        <input name="user" autoComplete="off" required />
                      </label>
                      <label>
                        Ordner
                        <input name="folder" defaultValue="INBOX" required />
                      </label>
                      <label>
                        Zugelassene Absender
                        <input
                          type="email"
                          multiple
                          name="senders"
                          disabled={all}
                          placeholder="rechnung@example.org"
                          required
                        />
                      </label>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={all}
                          onChange={(e) => allowAll(e.target.checked)}
                        />
                        Alle Absender zulassen · nur für einen vorgefilterten Rechnungsordner
                      </label>
                      <label className="check">
                        <input type="checkbox" name="archive" />
                        Originalmails zusätzlich lokal unverschlüsselt sichern
                      </label>
                    </div>
                  )}
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={paperless}
                      onChange={(e) => optional(e.target.checked)}
                    />
                    Vorhandenes Paperless-ngx anbinden
                  </label>
                  {paperless && (
                    <div className="statement-grid">
                      <label>
                        Paperless-Adresse
                        <input
                          type="url"
                          name="url"
                          placeholder="https://archiv.example.org"
                          required
                        />
                      </label>
                      <label>
                        Tag-ID für diesen Betrieb
                        <input type="number" name="tag" min="1" required />
                      </label>
                    </div>
                  )}
                  <small>
                    Diese Angaben werden als Datei auf deinem Gerät gespeichert. Passwort oder API-Token
                    nur beim Abrufdienst hinterlegen.
                  </small>
                  <Button type="submit" disabled={!mail && !paperless}>
                    Quellendatei herunterladen
                  </Button>
                </form>
                <p>
                  Bewahre die Zieldatei vertraulich auf. Sie berechtigt zur Zustellung. Beim
                  Jahreswechsel ist eine neue Kopplung nötig.
                </p>
                {queue && !queue.active && !count && (
                  <Button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const text = JSON.stringify(await intake.setup(), null, 2)
                        hold(text)
                        download(text, 'ziel.json')
                        show(await intake.list())
                      })
                    }
                  >
                    Dienst koppeln und Zieldatei laden
                  </Button>
                )}
                {config && (
                  <Button onClick={() => download(config, 'ziel.json')}>Zieldatei erneut laden</Button>
                )}
                {queue?.active && (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          'Zustellung für dieses Firmenjahr sofort sperren? Bereits eingegangene Belege bleiben erhalten.'
                        )
                      )
                        run(async () => {
                          await intake.stop(queue.channel!)
                          hold(undefined)
                          show(await intake.list())
                        })
                    }}
                  >
                    Zugang widerrufen
                  </Button>
                )}
              </details>
            </div>
          ) : (
            <small>
              Automatisch abrufen über den privaten Server unter Betrieb → Verbindungen oder im
              gehosteten Tresor mit lokalem Abrufdienst. Paperless-ngx ist optional.
            </small>
          )}
          {busy && <p role="status">Bitte warten …</p>}
          {message && <p className="note">{message}</p>}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </section>
  )
}
