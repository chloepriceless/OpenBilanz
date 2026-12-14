import { useState } from 'react'
import { Copy, Download, Clock3 } from 'lucide-react'
import { Button, day, download, money } from '../../packages/ui/index.tsx'
import { today, sum, type State } from '../../packages/core/schema.ts'
import { plusDays } from '../../packages/automation/calendar.ts'
import { noticeStatus, stages } from '../../packages/invoices/notices.ts'
import { reminder, remaining } from '../../packages/invoices/index.ts'
import type { Invoice } from '../../packages/invoices/ledger.ts'
import type { Save } from './forms.tsx'
import { errorText } from './letters.tsx'

type Props = { s: State; approve: boolean; save: Save }
export function Notice({ s, i, approve, save }: { i: Invoice } & Props) {
  const [next, set] = useState(plusDays(today(), 7)),
    [error, warn] = useState(''),
    [copied, mark] = useState(false),
    [busy, wait] = useState(false)
  const status = noticeStatus(i)
  const text = reminder(s, i)
  if (i.direction !== 'out' || (!status.late && !i.reminded)) return null
  return (
    <details className="notice-history">
      <summary>
        {status.late ? status.action : 'Mahnverlauf'}
        {i.reminded && ' · Letzter Vermerk ' + day(i.reminded)}
      </summary>
      <div className="stack">
        {i.reminded && !i.notices?.length && (
          <small>Zahlungserinnerung am {day(i.reminded)} · früherer Stand</small>
        )}
        {i.notices?.map((n) => (
          <div key={n.stage} className="row">
            <span>
              {stages[n.stage - 1]} · {day(n.date)}
              <small>
                Vermerkt von {n.by} · Wiedervorlage {day(n.followUp)}
              </small>
            </span>
            <b>{money(n.cents)}</b>
          </div>
        ))}
        {status.late && (
          <>
            <div className="notice-track">
              {stages.map((label, j) => (
                <span
                  key={j}
                  className={status.level > j ? 'done' : status.level === j ? 'current' : ''}
                >
                  {label}
                </span>
              ))}
            </div>
            {status.level >= 3 ? (
              <p>
                Alle Stufen vermerkt. Prüfe den Vorgang persönlich. Wiedervorlage am {day(status.next)}.
              </p>
            ) : !status.ready ? (
              <p>Nächste Prüfung am {day(status.next)}. Bitte bis dahin Zahlungseingänge abgleichen.</p>
            ) : (
              <>
                <pre>{text}</pre>
                <div className="tools">
                  <Button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(text)
                        mark(true)
                      } catch {
                        warn('Bitte den Text manuell kopieren.')
                      }
                    }}
                  >
                    <Copy />
                    {copied ? 'Kopiert' : 'Text kopieren'}
                  </Button>
                  <Button onClick={() => download(text, 'Erinnerung-' + i.id + '.txt', 'text/plain')}>
                    <Download />
                    Text herunterladen
                  </Button>
                </div>
                {approve && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault()
                      wait(true)
                      warn('')
                      try {
                        await save({ type: 'remind', id: i.id, followUp: next })
                        mark(false)
                        set(plusDays(today(), 7))
                      } catch (e) {
                        warn(errorText(e))
                      } finally {
                        wait(false)
                      }
                    }}
                  >
                    <label>
                      Wiedervorlage
                      <input
                        type="date"
                        min={plusDays(today(), 1)}
                        value={next}
                        required
                        onChange={(e) => set(e.target.value)}
                      />
                    </label>
                    <small>
                      Versende die Nachricht selbst. Bestätige erst danach den Versand. OpenBilanz
                      berechnet keine Gebühren und versendet keine Nachrichten.
                    </small>
                    <Button className="primary" type="submit" disabled={busy}>
                      Versand vermerken
                    </Button>
                  </form>
                )}
              </>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </details>
  )
}
export function Dunning(props: Props) {
  const { s } = props
  const [filter, choose] = useState('Alle')
  const rows = s.invoices
    .map((i) => ({ i, status: noticeStatus(i), amount: remaining(s, i) }))
    .filter((r) => r.status.late)
    .sort((a, b) => a.status.next.localeCompare(b.status.next))
  const ready = rows.filter((r) => r.status.ready)
  const visible = rows.filter(
    (r) =>
      filter === 'Alle' ||
      (filter === 'Versand prüfen'
        ? r.status.ready
        : filter === 'Persönlich prüfen'
          ? r.status.level === 3
          : !r.status.ready && r.status.level < 3)
  )
  return (
    <section>
      <div className="row">
        <h2>
          <Clock3 /> Mahnwesen
        </h2>
        <span className="pill">
          {ready.length} zur Prüfung · {money(sum(ready.map((r) => r.amount)))}
        </span>
      </div>
      <p>
        Überfällige Forderungen nach Wiedervorlage. Prüfe die Restbeträge nach Teilzahlungen und gleiche
        die Bank vor dem Versand ab.
      </p>
      <div className="tools">
        {['Alle', 'Versand prüfen', 'Warten', 'Persönlich prüfen'].map((k) => (
          <Button key={k} aria-pressed={k === filter} onClick={() => choose(k)}>
            {k}
          </Button>
        ))}
      </div>
      {visible.map(({ i, status, amount }) => (
        <div key={i.id} className="block">
          <div className="row">
            <div>
              <b>{i.customer}</b>
              <small>{[i.number, i.description].filter(Boolean).join(' · ')}</small>
            </div>
            <b>{money(amount)}</b>
          </div>
          <small>
            Fällig am {day(i.due)} · {status.days} Tage überfällig
            {!status.ready ? ' · Wiedervorlage ' + day(status.next) : ''}
          </small>
          <Notice {...props} i={i} />
        </div>
      ))}
      {!visible.length && <p>Keine überfälligen Forderungen für diese Auswahl.</p>}
    </section>
  )
}
