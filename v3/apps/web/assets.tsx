import { useState } from 'react'
import { ArrowRight, Plus, Calculator } from 'lucide-react'
import { acquisitions, assetRegister, schedule } from '../../packages/accounting/assets.ts'
import { finder } from '../../packages/accounting/index.ts'
import { sum, type State, type Entry, type Action } from '../../packages/core/schema.ts'
import { Button, day, money } from '../../packages/ui/index.tsx'
type Props = {
  canDraft: boolean
  s: State
  doIt: (a: Action) => void
  approve: boolean
  show: (p: string) => void
}
function Setup({ s, e, doIt }: { s: State; e: Entry; doIt: Props['doIt'] }) {
  const [life, set] = useState(''),
    [name, rename] = useState(e.text.slice(0, 120))
  const valid = Number.isInteger(+life) && +life > 0 && +life <= 1200
  return (
    <div className="block">
      <div className="row">
        <b>{e.text}</b>
        <b>{money(e.cents)}</b>
      </div>
      <small>
        {day(e.date)} · {e.debit} · {finder(s)(e.debit)?.name}
      </small>
      <details>
        <summary>Als Anlage erfassen</summary>
        <div className="pair asset-fields">
          <label>
            Anlagenname
            <input maxLength={120} value={name} onChange={(x) => rename(x.target.value)} />
          </label>
          <label>
            Nutzungsdauer in Monaten
            <input
              type="number"
              min="1"
              max="1200"
              value={life}
              onChange={(x) => set(x.target.value)}
            />
          </label>
        </div>
        {valid && <p>Abschreibung im ersten Jahr · {money(schedule(e, +life)[0].amount)}</p>}
        <Button
          disabled={!valid || !name.trim()}
          onClick={() => doIt({ type: 'asset', payload: { name, life: +life, entry: e.id } })}
        >
          Anlage speichern
        </Button>
      </details>
    </div>
  )
}
function Disposal({ s, id, doIt }: { s: State; id: string; doIt: Props['doIt'] }) {
  const [date, setDate] = useState(''),
    [reason, setReason] = useState('')
  return (
    <details>
      <summary>Abgang zum Buchwert null erfassen</summary>
      <p>
        Nur für einen tatsächlichen Abgang. Verkaufserlös und Umsatzsteuer bei Bedarf separat buchen.
        Der Abgang beendet den Vortrag ins Folgejahr.
      </p>
      <label>
        Abgangsdatum
        <input
          type="date"
          min={s.year + '-01-01'}
          max={s.year + '-12-31'}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <label>
        Grund und Beleg
        <input maxLength={180} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <Button
        disabled={!date || !reason.trim() || s.closed.includes(Number(date.slice(5, 7)))}
        onClick={() => doIt({ type: 'disposeWrittenOff', id, date, reason })}
      >
        Abgang bestätigen
      </Button>
    </details>
  )
}

export function Assets({ canDraft, s, approve, show, doIt }: Props) {
  const register = assetRegister(s),
    available = acquisitions(s)
  return (
    <div className="closing-grid">
      <section>
        <div className="row">
          <h2>Anlagenverzeichnis</h2>
          <span className="badge">{register.length} erfasst</span>
        </div>
        <div className="month-volume">
          <div>
            <small>Geplante AfA {s.year}</small>
            <strong>{money(sum(register.map((a) => a.booking.cents)))}</strong>
          </div>
          <div>
            <small>Gebucht</small>
            <b>{money(sum(register.filter((a) => a.posted).map((a) => a.booking.cents)))}</b>
          </div>
        </div>
        {!register.length && (
          <p>
            Wähle eine Anschaffung aus dem Journal und trage die Nutzungsdauer ein. Hier erscheint der
            Plan bis zum letzten Jahr.
          </p>
        )}
        {register.map((a) => (
          <div className="block" key={a.id}>
            <div className="row">
              <h3>{a.name}</h3>
              <span className={a.posted ? 'pill' : 'badge'}>
                {a.disposal
                  ? 'Abgegangen'
                  : !a.plan.length
                    ? 'Abgeschrieben'
                    : a.posted
                      ? 'Gebucht'
                      : a.pending
                        ? 'Zur Freigabe'
                        : 'Geplant'}
              </span>
            </div>
            <p>
              {day(a.date)} · Konto {a.account} · {money(a.cost)} · {a.life} Monate
            </p>
            {!a.plan.length ? (
              a.disposal ? (
                <p>
                  Abgang am {day(a.disposal.date)} · {a.disposal.reason}
                </p>
              ) : (
                <>
                  <p>Buchwert null. Weiter im Brutto-Anlagenspiegel enthalten.</p>
                  {approve && !s.closed.includes(12) && <Disposal s={s} id={a.id} doIt={doIt} />}
                </>
              )
            ) : (
              <>
                <div className="row">
                  <b>AfA zum 31.12.{s.year}</b>
                  <b>{money(a.booking.cents)}</b>
                </div>
                <small>
                  Soll {a.booking.debit} an Haben {a.booking.credit}
                </small>
                <details>
                  <summary>Abschreibungsplan</summary>
                  {a.plan.map((p) => (
                    <div className="listline" key={p.year}>
                      <span>
                        {p.year}
                        <small>{p.months} Monate</small>
                      </span>
                      <b>
                        {money(p.amount)}
                        <small>Restwert {money(p.bookValue)}</small>
                      </b>
                    </div>
                  ))}
                  {approve &&
                    !a.pending &&
                    !a.posted &&
                    !a.carried &&
                    !s.entries.some((e) => e.depreciation === a.id) && (
                      <Button onClick={() => doIt({ type: 'unregisterAsset', id: a.id })}>
                        Zuordnung lösen
                      </Button>
                    )}
                </details>
              </>
            )}
            {a.conflict && (
              <p role="alert">Doppelte oder abweichende AfA in Journal und Jahresakte prüfen.</p>
            )}
            {a.canPropose && approve && (
              <div className="tools">
                <Button className="primary" onClick={() => doIt({ type: 'depreciate', id: a.id })}>
                  AfA vorschlagen
                  <ArrowRight />
                </Button>
              </div>
            )}
            {!a.posted && !a.pending && s.closed.includes(12) && <p>Dezember ist gesperrt.</p>}
          </div>
        ))}
      </section>
      <div className="stack">
        <section>
          <div className="row">
            <h2>Anschaffungen</h2>
            {canDraft && (
              <Button onClick={() => show('Buchung')}>
                <Plus />
                Buchung
              </Button>
            )}
          </div>
          <p>Zugänge im Soll auf 0100, 0135, 0400, 0440, 0500, 0520, 0540 und 0650.</p>
          {available.map((e) =>
            approve ? (
              <Setup s={s} key={e.id} e={e} doIt={doIt} />
            ) : (
              <p key={e.id}>
                {e.text} · {money(e.cents)}
              </p>
            )
          )}
          {!available.length && <p>Keine weiteren passenden Buchungen im Journal.</p>}
        </section>
        <section>
          <div className="tools">
            <Calculator />
            <h2>Lineare Planung</h2>
          </div>
          <p>
            Der Plan verteilt den Buchungsbetrag ab dem Anschaffungsmonat auf die angegebene
            Nutzungsdauer. Prüfe Betrag und Dauer vor der Freigabe. Bereits manuell gebuchte AfA wird
            nicht automatisch erkannt.
          </p>
          <p>Nur der Vorschlag für das aktuelle Geschäftsjahr gelangt in den Posteingang.</p>
        </section>
      </div>
    </div>
  )
}
