import { useState } from 'react'
import { Button, day, money } from '../../packages/ui/index.tsx'

import { cents } from '../../packages/core/schema.ts'
import { review } from '../../packages/automation/review.ts'
import { finder } from '../../packages/accounting/index.ts'
import { euro, Form, type View } from './business-ui.tsx'
export function Learn({ s, run, edit, save, go }: View) {
  const [selected, pick] = useState<string[]>([]),
    [hidden, toggle] = useState(false)
  const rows = review(s, true).bank.flatMap((r) =>
    r.proposal && !r.ambiguous
      ? [{ ...r, p: r.proposal, ignored: !!s.business?.ignored.includes(r.id) }]
      : []
  )
  const chosen = rows.filter((r) => !r.ignored && selected.includes(r.id))
  return (
    <section className="stack">
      <div className="row">
        <h2>Buchungen vorbereiten</h2>
        <Button onClick={() => go('Automationen')}>Regeln verwalten</Button>
      </div>
      <p className="note">
        Gleiche Zahlungsrichtung und eindeutiges Gegenkonto an mindestens zwei früheren Buchungstagen
        ergeben einen Lernvorschlag. Eigene Regeln und Betragsgrenzen haben Vorrang. Nur eindeutige
        Treffer erscheinen hier. Die Freigabe erfolgt im Posteingang.
      </p>
      <div className="row">
        <label className="check">
          <input type="checkbox" checked={hidden} onChange={(e) => toggle(e.target.checked)} />
          Ausgeblendete anzeigen
        </label>
        {edit && (
          <Button
            className="primary"
            disabled={!chosen.length || chosen.length > 100}
            onClick={() =>
              run({
                type: 'learnedBatch',
                rows: chosen.map((r) => ({ bank: r.id, account: r.p.account })),
              })
            }
          >
            {chosen.length} Entwürfe vorbereiten
          </Button>
        )}
      </div>
      {!rows.some((r) => hidden || !r.ignored) && (
        <small>Derzeit keine passenden Umsätze. Weitere Zahlungen findest du unter Bank.</small>
      )}
      {rows
        .filter((r) => hidden || !r.ignored)
        .map((r) => (
          <div key={r.id} className="block stack">
            <div className="row">
              <label className="check">
                <input
                  type="checkbox"
                  disabled={!edit || r.ignored}
                  checked={!r.ignored && selected.includes(r.id)}
                  onChange={(e) =>
                    pick(e.target.checked ? [...selected, r.id] : selected.filter((v) => v !== r.id))
                  }
                />
                {day(r.date)} · {r.text}
              </label>
              <b>{money(r.incoming ? r.cents : -r.cents)}</b>
            </div>
            <div className="row">
              <span>
                {r.p.account} · {finder(s)(r.p.account)?.name}
                <small>
                  {r.p.history ? r.p.history + ' frühere Buchungen' : 'Regel · ' + r.p.rule}
                  {r.receipt?.reference ? ' · Beleg ' + r.receipt.reference : ' · ohne Beleg'}
                </small>
              </span>
              {edit && (
                <Button
                  onClick={() => {
                    pick(selected.filter((x) => x !== r.id))
                    run({ type: 'ignoreHint', id: r.id, ignore: !r.ignored })
                  }}
                >
                  {r.ignored ? 'Wieder einblenden' : 'Ausblenden'}
                </Button>
              )}
            </div>
            {edit && r.p.history && !r.ignored && (
              <details>
                <summary>Aus Treffer eine feste Regel erstellen</summary>
                <Form
                  submit={(v) =>
                    save({
                      type: 'rule',
                      payload: {
                        account: r.p.account,
                        incoming: r.incoming,
                        contains: v.contains,
                        maxCents: cents(v.max),
                      },
                    })
                  }
                >
                  <div className="pair">
                    <label>
                      Text enthält
                      <input name="contains" required defaultValue={r.text} />
                    </label>
                    <label>
                      Höchstbetrag in €<input name="max" required defaultValue={euro(r.cents)} />
                    </label>
                  </div>
                  <Button type="submit">Regel zur Prüfung vorlegen</Button>
                </Form>
              </details>
            )}
          </div>
        ))}
    </section>
  )
}
