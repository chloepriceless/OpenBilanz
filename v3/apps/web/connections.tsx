import { useEffect, useState } from 'react'
import { day, download, Button } from '../../packages/ui/index.tsx'
import {
  papers,
  standard,
  type Request,
  type Result,
  type PortalView,
} from '../../packages/sdk/services.ts'
import type { State } from '../../packages/core/schema.ts'
import type { Actor } from '../../packages/permissions/index.ts'
import type { Client } from '../../packages/sdk/index.ts'
import { months } from './months.ts'
import { errorText, readForm } from './letters.tsx'
import type { Save } from './forms.tsx'

export function Portal({ token }: { token: string }) {
  const [view, set] = useState<PortalView>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  async function call(data: { type: string; name?: string; status?: string }) {
    wait(true)
    fail('')
    try {
      const res = await fetch('/exchange', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        cache: 'no-store',
        redirect: 'error',
        body: JSON.stringify(data),
      })
      if (!res.ok) throw Error()
      if (data.type === 'download')
        download(await res.blob(), view?.advisor ? 'Kanzlei.zip' : 'Dokument.pdf')
      else set(await res.json())
    } catch {
      fail(
        'Freigabe nicht verfügbar. Bitte den ursprünglichen Link erneut öffnen oder eine neue Freigabe anfordern.'
      )
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void call({ type: 'view' })
  }, [])
  return (
    <div className="portal-shell">
      <section className="stack">
        <small>OpenBilanz · {view?.advisor ? 'Kanzleizugang' : 'Kundenportal'}</small>
        {view && (
          <>
            <h1>{view.company}</h1>
            <h2>{view.title}</h2>
            {view.status && (
              <p>
                Status · {view.status}
                {view.until && ' · Angebot gültig bis ' + day(view.until)}
              </p>
            )}
            <Button disabled={busy} className="primary" onClick={() => call({ type: 'download' })}>
              {view.advisor ? 'Monatspaket herunterladen' : 'PDF herunterladen'}
            </Button>
            {view.decision && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const f = readForm(e.currentTarget)
                  void call({ type: 'decision', name: f.name, status: f.status })
                }}
              >
                <label>
                  Vollständiger Name
                  <input name="name" minLength={2} maxLength={100} required />
                </label>
                <label>
                  Entscheidung
                  <select required name="status" defaultValue="">
                    <option disabled value="">
                      Bitte wählen
                    </option>
                    <option value="Angenommen">Angebot annehmen</option>
                    <option value="Abgelehnt">Angebot ablehnen</option>
                  </select>
                </label>
                <label className="check">
                  <input type="checkbox" required />
                  Ich habe das Angebot geprüft und darf diese Entscheidung treffen.
                </label>
                <Button disabled={busy} type="submit">
                  Entscheidung verbindlich übermitteln
                </Button>
              </form>
            )}
            <small>
              Dieser persönliche Link gilt bis {new Date(view.expires).toLocaleString('de-DE')}. Bitte
              vertraulich behandeln.
            </small>
          </>
        )}
        {busy && <p>Wird geladen …</p>}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  )
}

type Props = { s: State; actor: Actor; client?: Client; refresh: () => Promise<void>; save: Save }
export function Connections({ s, actor, client, save, refresh }: Props) {
  const [status, set] = useState<Result>(),
    [error, fail] = useState(''),
    [message, tell] = useState(''),
    [busy, wait] = useState(false)
  const [link, show] = useState(''),
    [key, choose] = useState(''),
    [month, period] = useState(1)
  const [kind, selectTemplate] = useState<'quote' | 'invoice'>('quote')
  const service = client?.service
  const owner = actor.role === 'owner'
  const list = papers(s),
    paper = list.find((p) => p.scope.kind + p.scope.id === key) ?? list[0],
    lastMail = s.log.findLast((x) => x.ref === paper?.scope.id && x.action.startsWith('E-Mail · ')),
    source = s.business?.templates?.[kind] ?? standard
  const load = () =>
    service?.(actor.tenant, s.revision, { type: 'status' })
      .then(set)
      .catch((e) => fail(errorText(e)))
  useEffect(() => {
    if (owner) void load()
  }, [service, actor.tenant, owner])
  async function perform(r: Request) {
    if (!service || busy) return
    fail('')
    tell('')
    wait(true)
    try {
      const response = await service(actor.tenant, s.revision, r)
      if (response.token) show(location.origin + '/#share=' + response.token)
      if (r.type === 'revoke') show('')
      tell(response.message ?? '')
      await load()
    } catch (e) {
      fail(errorText(e))
    } finally {
      if (['send', 'bank', 'mailbox', 'paperless'].includes(r.type)) await refresh()
      wait(false)
    }
  }
  function days() {
    return (
      <label>
        Zugriff in Tagen
        <input required name="days" type="number" defaultValue="7" min="1" max="90" />
      </label>
    )
  }
  if (!owner) return <section>Dienste und Freigaben verwalten die Inhaber dieser Firma.</section>
  return (
    <>
      {!service && (
        <section>
          <h2>Server erforderlich</h2>
          <p>
            Die Vorlage kannst du hier bearbeiten. Den Rechnungseingang findest du unter Belege. Für
            Qonto, direkten IMAP-Abruf, PDF-Versand und zeitlich begrenzte Links den OpenBilanz-Server
            öffnen und als Inhaber anmelden. Im lokalen Modus bleiben die Daten auf diesem Gerät.
          </p>
        </section>
      )}
      {service && (
        <section className="stack">
          <h2>Kontoumsätze und Belege</h2>
          <div className="row">
            <span>
              <b>Qonto · {status?.bank ? 'eingerichtet' : 'nicht eingerichtet'}</b>
              <small>Gebuchte Euro-Umsätze als Entwurf im Posteingang.</small>
            </span>
            <div className="tools">
              <select aria-label="Bankmonat" value={month} onChange={(e) => period(+e.target.value)}>
                {months.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m} {s.year}
                  </option>
                ))}
              </select>
              <Button
                disabled={busy || !status?.bank || s.closed.includes(month)}
                onClick={() => perform({ type: 'bank', month })}
              >
                Umsätze abrufen
              </Button>
            </div>
          </div>
          <div className="row">
            <span>
              <b>
                Belegpostfach ·{' '}
                {status?.imap
                  ? status.minutes
                    ? 'alle ' + status.minutes + ' Minuten'
                    : 'manuell'
                  : 'nicht eingerichtet'}
              </b>
              <small>
                PDF, XML, PNG und JPEG ·{' '}
                {status?.historical ? 'ab gewähltem Startdatum' : 'letzte 25 Nachrichten'}. Dubletten
                werden übersprungen.
              </small>
            </span>
            <Button disabled={busy || !status?.imap} onClick={() => perform({ type: 'mailbox' })}>
              Postfach abrufen
            </Button>
          </div>
          <div className="row">
            <span>
              <b>Paperless-ngx · {status?.paperless ? 'verbunden' : 'optional'}</b>
              <small>
                Originale und OCR-Text mit dem konfigurierten Tag. Das Archiv bleibt unverändert.
              </small>
            </span>
            <Button
              disabled={busy || !status?.paperless}
              onClick={() => perform({ type: 'paperless' })}
            >
              Paperless abrufen
            </Button>
          </div>
          <small>Die Zugangsdaten werden auf dem Server für diese Firma eingerichtet.</small>
        </section>
      )}
      <section className="stack">
        <h2>Vorlagen für den PDF-Versand</h2>
        <div className="tools">
          <Button aria-pressed={kind === 'quote'} onClick={() => selectTemplate('quote')}>
            Angebotsvorlage
          </Button>
          <Button aria-pressed={kind === 'invoice'} onClick={() => selectTemplate('invoice')}>
            Rechnungsvorlage
          </Button>
        </div>
        <form
          key={kind}
          onSubmit={async (e) => {
            e.preventDefault()
            const { subject, body } = readForm(e.currentTarget)
            fail('')
            try {
              await save({ type: 'mailTemplate', kind, payload: { subject, body } })
            } catch (e) {
              fail(errorText(e))
            }
          }}
        >
          <small>{'Platzhalter · {{Kunde}}, {{Typ}}, {{Nummer}}, {{Firma}}, {{Betreff}}'}</small>
          <label>
            Betreffzeile
            <input required name="subject" maxLength={120} defaultValue={source.subject} />
          </label>
          <label>
            Nachricht
            <textarea required name="body" rows={6} maxLength={4000} defaultValue={source.body} />
          </label>
          <Button type="submit">Vorlage speichern</Button>
        </form>
      </section>
      {service && (
        <>
          <section className="stack">
            <h2>Kundenportal und E-Mail</h2>
            {!paper ? (
              <p>
                Für die Freigabe zuerst ein Angebot mit eingerichtetem Briefpapier speichern oder eine
                Rechnung ausstellen.
              </p>
            ) : (
              <>
                <label>
                  Dokument
                  <select
                    value={paper.scope.kind + paper.scope.id}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {list.map((p) => (
                      <option key={p.scope.kind + p.scope.id} value={p.scope.kind + p.scope.id}>
                        {p.title} · {p.customer}
                      </option>
                    ))}
                  </select>
                </label>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void perform({
                      type: 'share',
                      scope: paper.scope,
                      days: +readForm(e.currentTarget).days,
                    })
                  }}
                >
                  <small>
                    Wer den Link besitzt, kann das PDF laden und bei offenen, gültigen Angeboten
                    einmalig über Annahme oder Ablehnung entscheiden. Der Name wird nicht unabhängig
                    geprüft.
                  </small>
                  <div className="tools">
                    {days()}
                    <Button disabled={busy || !status?.links} type="submit">
                      Kundenlink erstellen
                    </Button>
                  </div>
                </form>
                <form
                  key={JSON.stringify(paper)}
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (paper.email)
                      void perform({
                        type: 'send',
                        acknowledge: e.currentTarget.querySelector<HTMLInputElement>(
                          '[name=acknowledge]'
                        )?.checked
                          ? lastMail?.revision
                          : undefined,
                        paper: paper.scope,
                        email: paper.email,
                        confirm: true,
                      })
                    e.currentTarget.reset()
                  }}
                >
                  <h3>
                    Direktversand · {status?.smtp ? 'SMTP eingerichtet' : 'SMTP nicht eingerichtet'}
                  </h3>
                  <div className="note">
                    <b>{paper.subject}</b>
                    {'\n\n' + paper.body}
                  </div>
                  {lastMail && !lastMail.action.endsWith('an Mailserver übergeben') && (
                    <label className="check">
                      <input type="checkbox" required name="acknowledge" />
                      Letzter Versand unbestätigt. Ich habe den Postausgang geprüft und möchte erneut
                      senden.
                    </label>
                  )}
                  {paper.email ? (
                    <label className="check">
                      <input type="checkbox" required />
                      PDF und gespeicherten Text jetzt an {paper.email} senden
                    </label>
                  ) : (
                    <small>
                      Ein verknüpfter Kundenkontakt mit passendem Namen und E-Mail-Adresse ist
                      erforderlich.
                    </small>
                  )}
                  <Button
                    type="submit"
                    className="primary"
                    disabled={busy || !paper.email || !status?.smtp}
                  >
                    PDF per E-Mail senden
                  </Button>
                </form>
              </>
            )}
          </section>
          <section className="stack">
            <h2>Kanzleizugang · DATEV</h2>
            <small>
              Das ZIP enthält Monatsjournal, DATEV-Stapel, Zuordnung und Belegindex. Ein geänderter
              Buchungsstand erfordert eine neue Freigabe.
            </small>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const f = readForm(e.currentTarget)
                void perform({
                  type: 'share',
                  days: +f.days,
                  scope: {
                    kind: 'advisor',
                    month: +f.month,
                    advisor: f.advisor,
                    client: f.client,
                    attachments: !!f.attachments,
                  },
                })
              }}
            >
              <div className="pair">
                <label>
                  Monat
                  <select name="month">
                    {months.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m} {s.year}
                      </option>
                    ))}
                  </select>
                </label>
                {days()}
                <label>
                  Beraternummer
                  <input name="advisor" required pattern="[0-9]{1,12}" inputMode="numeric" />
                </label>
                <label>
                  Mandantennummer
                  <input name="client" required pattern="[0-9]{1,12}" inputMode="numeric" />
                </label>
              </div>
              <label className="check">
                <input name="attachments" type="checkbox" />
                Verknüpfte Originalbelege mit freigeben
              </label>
              <Button type="submit" disabled={busy || !status?.links}>
                Kanzleilink erstellen
              </Button>
            </form>
          </section>
          <section className="stack">
            <h2>Erteilte Freigaben</h2>
            {!status?.links?.length && <small>Keine Freigaben vorhanden.</small>}
            {status?.links?.map((x) => (
              <div className="row block" key={x.id}>
                <span>
                  {x.title}
                  <small>
                    {Date.parse(x.expires) < Date.now() ? 'Abgelaufen' : 'Gültig bis'} ·{' '}
                    {new Date(x.expires).toLocaleString('de-DE')}
                  </small>
                </span>
                <Button disabled={busy} onClick={() => perform({ type: 'revoke', id: x.id })}>
                  Widerrufen
                </Button>
              </div>
            ))}
          </section>
        </>
      )}
      {(link || message || error || busy) && (
        <section className="stack feedback">
          {busy && <p>Wird verarbeitet …</p>}
          {message && <p role="status">{message}</p>}
          {error && <p role="alert">{error}</p>}
          {link && (
            <>
              <label>
                Link jetzt sichern. Er wird nur hier angezeigt.
                <input readOnly value={link} onFocus={(e) => e.target.select()} />
              </label>
              <small>
                Empfänger benötigen Zugriff auf diesen Server. Eine lokale Adresse funktioniert nur mit
                entsprechendem Zugang.
              </small>
              <div className="tools">
                <Button
                  onClick={() =>
                    navigator.clipboard
                      .writeText(link)
                      .then(() => tell('Link kopiert.'))
                      .catch(() => fail('Link im Feld markieren und kopieren.'))
                  }
                >
                  Link kopieren
                </Button>
                <Button onClick={() => show('')}>Link ausblenden</Button>
              </div>
            </>
          )}
          {!busy && (
            <Button
              onClick={() => {
                fail('')
                tell('')
                show('')
              }}
            >
              Schließen
            </Button>
          )}
        </section>
      )}
    </>
  )
}
