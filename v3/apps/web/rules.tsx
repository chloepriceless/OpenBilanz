import { useState } from 'react'
import { Trash2, ArrowUp, ArrowDown, Plus, ChevronRight, Pause, Play } from 'lucide-react'
import { type State, type Action, cents, rule } from '../../packages/core/schema.ts'
import { accounts, ownAccounts, finder } from '../../packages/accounting/index.ts'
import { type Rule, testRule } from '../../packages/automation/rules.ts'
import { Button, day, money, Panel } from '../../packages/ui/index.tsx'
import type { Save } from './forms.tsx'
type Saved = State['rules'][number]
const operators = {
  contains: 'enthält',
  starts: 'beginnt mit',
  ends: 'endet mit',
  exclude: 'enthält nicht',
}
type Condition = NonNullable<Rule['conditions']>[number]
const euros = (n?: number) => (n ? (n / 100).toFixed(2).replace('.', ',') : '')
const bankOnly = 'Beide Richtungen (nur Bank)'
const direction = (incoming?: boolean, bank?: boolean) =>
  bank && incoming === undefined
    ? bankOnly
    : incoming === undefined
      ? 'Beide Richtungen'
      : incoming
        ? 'Eingang'
        : 'Ausgang'
export function Route({ s, r }: { s: State; r: Rule }) {
  return (
    <div className="rule-path">
      <span>
        <small>{direction(r.incoming, r.bankOnly)}</small>
        <b>{r.contains}</b>
        {r.conditions?.map((c, j) => (
          <small key={j}>
            {c.op === 'exclude' ? 'und' : r.mode === 'any' ? 'oder' : 'und'} {operators[c.op]} „{c.text}
            “
          </small>
        ))}
      </span>
      <ChevronRight />
      <span>
        <small>Betrag</small>
        {r.minCents ? money(r.minCents) + ' – ' : 'bis '}
        {money(r.maxCents)}
      </span>
      <ChevronRight />
      <span>
        <small>Gegenkonto</small>
        {r.account} · {finder(s)(r.account)?.name}
      </span>
    </div>
  )
}
export function RuleForm({ s, save, original }: { s: State; save: Save; original?: Saved }) {
  const [conditions, setConditions] = useState<Condition[]>(original?.conditions ?? []),
    [any, allowAny] = useState(original?.mode === 'any')
  function patch(i: number, value: Partial<Condition>) {
    setConditions(conditions.map((c, j) => (i === j ? { ...c, ...value } : c)))
  }
  const [text, change] = useState(original?.contains ?? ''),
    [side, setSide] = useState(direction(original?.incoming, original?.bankOnly)),
    [min, lower] = useState(euros(original?.minCents)),
    [max, upper] = useState(euros(original?.maxCents)),
    [account, choose] = useState(original?.account ?? '6805')
  const [error, warn] = useState(''),
    [busy, wait] = useState(false)
  function parse() {
    try {
      return rule.parse({
        contains: text,
        ...(conditions.length ? { conditions, mode: any ? 'any' : 'all' } : {}),
        incoming: side === 'Beide Richtungen' || side === bankOnly ? undefined : side === 'Eingang',
        ...(side === bankOnly ? { bankOnly: true } : {}),
        minCents: min.trim() ? cents(min) : undefined,
        maxCents: cents(max),
        account,
      })
    } catch {
      return
    }
  }
  const value = parse()
  const results = value ? testRule(s, value, original?.id) : []
  const shadowed = results.filter((x) => x.prior).length
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!value) return
        wait(true)
        warn('')
        try {
          await save({ type: 'rule', payload: value, replace: original?.id })
        } catch (e) {
          warn((e as Error).message)
        } finally {
          wait(false)
        }
      }}
    >
      <div className="rule-steps">
        <div>
          <h3>1 · Wenn ein Umsatz eingeht oder abgeht</h3>
          <label>
            Zahlungsrichtung
            <select value={side} onChange={(e) => setSide(e.target.value)}>
              <option>{bankOnly}</option>
              {[undefined, true, false].map((d) => (
                <option key={direction(d)}>{direction(d)}</option>
              ))}
            </select>
          </label>
        </div>
        <div>
          <h3>2 · Wenn Text und Betrag passen</h3>
          <label>
            Banktext enthält
            <input
              value={text}
              required
              maxLength={400}
              placeholder="z. B. Hetzner"
              onChange={(e) => change(e.target.value)}
            />
          </label>
          {!!conditions.length && (
            <div className="segments">
              <Button aria-pressed={!any} onClick={() => allowAny(false)}>
                Alle Begriffe
              </Button>
              <Button aria-pressed={any} onClick={() => allowAny(true)}>
                Einer genügt
              </Button>
            </div>
          )}
          {conditions.map((c, j) => (
            <div className="condition-row" key={j}>
              <select
                aria-label={'Bedingung ' + (j + 1)}
                value={c.op}
                onChange={(e) => patch(j, { op: e.target.value as Condition['op'] })}
              >
                {Object.entries(operators).map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
              <input
                required
                maxLength={120}
                value={c.text}
                placeholder="Text"
                aria-label={'Suchbegriff ' + (j + 1)}
                onChange={(e) => patch(j, { text: e.target.value })}
              />
              <Button
                aria-label={'Bedingung ' + (j + 1) + ' entfernen'}
                onClick={() => setConditions(conditions.filter((_, k) => j !== k))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button
            disabled={conditions.length >= 8}
            onClick={() => setConditions([...conditions, { op: 'contains', text: '' }])}
          >
            <Plus />
            Bedingung hinzufügen
          </Button>
          {conditions.length > 0 && (
            <small>
              Ausschlüsse gelten immer. Richtung und Betragsgrenzen müssen ebenfalls passen.
            </small>
          )}
          <div className="pair">
            <label>
              Ab EUR (optional)
              <input inputMode="decimal" value={min} onChange={(e) => lower(e.target.value)} />
            </label>
            <label>
              Maximalbetrag in EUR
              <input inputMode="decimal" required value={max} onChange={(e) => upper(e.target.value)} />
            </label>
          </div>
        </div>
        <div>
          <h3>3 · Dann ein Konto vorschlagen</h3>
          <label>
            Gegenkonto
            <select value={account} onChange={(e) => choose(e.target.value)}>
              {[...accounts, ...ownAccounts(s)]
                .filter((x) => x.nr !== '1800' && x.nr !== '9000')
                .map((x) => (
                  <option key={x.nr} value={x.nr}>
                    {x.nr} · {x.name}
                  </option>
                ))}
            </select>
          </label>
          <small>
            {side === 'Beide Richtungen'
              ? 'Auch für Belege mit erkanntem Betrag.'
              : side === bankOnly
                ? 'Nur für Bankumsätze, unabhängig von der Richtung.'
                : 'Gilt nur für Bankumsätze dieser Richtung.'}
          </small>
        </div>
      </div>
      {value && <Route s={s} r={value} />}
      <div className="note">
        <b>Probelauf · {results.length} Treffer</b>
        {!value ? (
          <p>Text und positiven Höchstbetrag eingeben. Die Untergrenze darf nicht höher liegen.</p>
        ) : (
          <>
            <p>
              Alle importierten Umsätze, einschließlich zugeordneter. {shadowed} mit vorrangiger Regel.
              Es wird nichts gebucht.
            </p>
            {results.slice(0, 5).map(({ row, prior }) => (
              <div key={row.id} className="block">
                <b>{row.text}</b>
                <small>
                  {day(row.date)} · {money(row.cents)} ·{' '}
                  {prior ? 'Vorrang für „' + prior + '“' : 'Konto ' + account}
                </small>
              </div>
            ))}
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" className="primary" disabled={!value || busy}>
        Zur Prüfung vorlegen
      </Button>
    </form>
  )
}
export function Rules({
  s,
  approve,
  canDraft,
  save,
  doIt,
}: {
  s: State
  approve: boolean
  canDraft: boolean
  save: Save
  doIt: (a: Action) => void
}) {
  const [editing, edit] = useState<Saved | 'new'>()
  return (
    <section>
      <div className="row">
        <h2>Kontierungsregeln</h2>
        {canDraft && (
          <Button className="primary" onClick={() => edit('new')}>
            <Plus />
            Regel erstellen
          </Button>
        )}
      </div>
      <p>
        Die erste passende aktive Regel bestimmt das Gegenkonto. Ohne passende Textregel vergleicht
        OpenBilanz frühere Buchungen an mindestens zwei Tagen. Du prüfst jeden Vorschlag.
      </p>
      {s.rules.map((r, i) => {
        const pending = s.drafts.some((d) => d.value.type === 'rule' && d.value.replace === r.id)
        return (
          <div key={r.id} className="block">
            <div className="row">
              <b>Priorität {i + 1}</b>
              <span className={r.paused ? 'badge' : 'pill'}>
                {r.paused ? 'Pausiert' : 'Aktiv'}
                {pending ? ' · Änderung in Prüfung' : ''}
              </span>
            </div>
            <Route s={s} r={r} />
            <div className="tools">
              {canDraft && (
                <Button disabled={pending} onClick={() => edit(r)}>
                  Bearbeiten
                </Button>
              )}
              {approve && (
                <>
                  <Button onClick={() => doIt({ type: 'pauseRule', id: r.id, paused: !r.paused })}>
                    {r.paused ? <Play /> : <Pause />}
                    {r.paused ? 'Aktivieren' : 'Pausieren'}
                  </Button>
                  {s.rules.length > 1 &&
                    [true, false].map((up) => (
                      <Button
                        aria-label={r.contains + (up ? ' nach oben' : ' nach unten')}
                        disabled={up ? i === 0 : i === s.rules.length - 1}
                        key={String(up)}
                        onClick={() => doIt({ type: 'moveRule', id: r.id, up })}
                      >
                        {up ? <ArrowUp /> : <ArrowDown />}
                      </Button>
                    ))}
                </>
              )}
            </div>
          </div>
        )
      })}
      {!s.rules.length && <p>Es sind noch keine Regeln hinterlegt.</p>}
      {editing && (
        <Panel
          title={editing === 'new' ? 'Regel erstellen' : 'Regel bearbeiten'}
          onClose={() => edit(undefined)}
        >
          <RuleForm original={editing === 'new' ? undefined : editing} s={s} save={save} />
        </Panel>
      )}
    </section>
  )
}
