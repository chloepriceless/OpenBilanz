import { useState } from 'react'
import { Bot, Send, Sparkles, ShieldCheck, History, ChevronRight } from 'lucide-react'
import { Button, Jump, money, Panel, day } from '../../packages/ui/index.tsx'
import type { State } from '../../packages/core/schema.ts'
import type { Client } from '../../packages/sdk/index.ts'
import { answer, questions } from '../../packages/reporting/assistant.ts'
import { months } from './months.ts'

type Request = { question: string; month: number }
type Props = {
  s: State
  month: number
  go: (page: string, month?: number) => void
  client?: Client
  model?: string
}
function Response({ s, request, go, client, model }: Omit<Props, 'month'> & { request: Request }) {
  const result = answer(s, request.question, request.month)
  if (result.topic === 'unknown')
    return (
      <section aria-live="polite">
        <h2>Frage eingrenzen</h2>
        <p>{result.note}</p>
      </section>
    )
  const { title, scope, facts } = result
  return (
    <section className="stack" aria-live="polite">
      <div className="row">
        <h2>{title}</h2>
        <span className="pill">{scope}</span>
      </div>
      <div className="answer-values">
        {facts.map((f) => (
          <div key={f.label}>
            <small>{f.label}</small>
            <strong>{f.unit === 'EUR-Cent' ? money(f.value) : f.value}</strong>
          </div>
        ))}
      </div>
      {!!result.rows.length && (
        <div>
          <small>
            {result.topic === 'invoices' ? 'Nach Fälligkeit' : 'Passende Vorgänge'} · bis zu fünf
            Einträge
          </small>
          {result.rows.map((r, i) => (
            <div className="listline" key={i}>
              <span>
                {r.text}
                <small>{day(r.date)}</small>
              </span>
              <b>{money(r.cents)}</b>
            </div>
          ))}
        </div>
      )}
      <div>
        <p>{result.note}</p>
        <small>
          Quelle · {result.source} · Stand {s.revision}
        </small>
      </div>
      <div className="tools">
        <Jump
          text={
            result.page === 'Fehlende Belege' ? 'Fehlende Belege anzeigen' : result.page + ' öffnen'
          }
          onClick={() => go(result.page, result.month)}
        />
      </div>
      <Explanation s={s} request={request} client={client} model={model} report={result} />
    </section>
  )
}

export function Explanation({
  s,
  request,
  client,
  model,
  report,
}: Omit<Props, 'month' | 'go'> & {
  request: Request
  report: { title: string; scope: string; facts: { label: string; value: number; unit: string }[] }
}) {
  const [confirm, show] = useState(false),
    [busy, wait] = useState(false),
    [extra, set] = useState(''),
    [error, warn] = useState('')
  const { title, scope, facts } = report
  const preview = JSON.stringify({ title, scope, facts })
  async function explain() {
    if (!client || !model) return
    wait(true)
    warn('')
    show(false)
    try {
      set(await client.explain(request.question, request.month, s.revision, preview, model))
    } catch (e) {
      warn((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      {' '}
      {client && model && !extra && (
        <Button disabled={busy} onClick={() => show(true)}>
          <Sparkles />
          {busy ? 'Erklärung wird erstellt …' : 'Mit Sprachmodell erklären'}
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
      {extra && (
        <div className="note">
          <b>KI-Erklärung · {model}</b>
          <p>{extra}</p>
          <small>Bitte mit den Kennzahlen abgleichen. KI kann sich irren.</small>
        </div>
      )}
      {confirm && (
        <Panel title="Datenfreigabe" onClose={() => show(false)}>
          <b>{model}</b>
          <p>
            Diese Kennzahlen und der Zeitraum werden einmalig zusammen mit einer allgemeinen Anweisung
            zur Erklärung an das konfigurierte Modell gesendet. Der Fragetext bleibt auf deinem
            OpenBilanz-Server.
          </p>
          <pre>{JSON.stringify({ title, scope, facts }, null, 2)}</pre>
          <Button className="primary" onClick={explain}>
            Jetzt an das Modell senden
          </Button>
          <Button onClick={() => show(false)}>Abbrechen</Button>
        </Panel>
      )}
    </>
  )
}

export function Assistant({ s, month, go, model, client }: Props) {
  const [value, input] = useState(''),
    [current, select] = useState(month),
    [recent, remember] = useState<Request[]>([])
  function ask(question: string, m = current) {
    if (!question.trim()) return
    input(question)
    select(m)
    remember(
      [{ question, month: m }, ...recent.filter((x) => x.month !== m || x.question !== question)].slice(
        0,
        6
      )
    )
  }
  const request = recent[0]
  return (
    <div className="closing-grid">
      <div className="stack">
        <section className="ask-box">
          <div className="row">
            <h2>
              <Bot /> Frag OpenBilanz
            </h2>
            <span className="pill">Lokale Analyse</span>
          </div>
          <p>
            Stell eine Frage zu deinen Zahlen. Für Monatsfragen kannst du den Monat auswählen oder
            ausschreiben.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              ask(value)
            }}
          >
            <textarea
              aria-label="Finanzfrage"
              rows={3}
              maxLength={400}
              placeholder="Was fehlt für den Monatsabschluss?"
              value={value}
              onChange={(e) => input(e.target.value)}
            />
            <div className="row">
              <select
                aria-label="Monat der Analyse"
                value={current}
                onChange={(e) => select(+e.target.value)}
              >
                {months.map((m, i) => (
                  <option value={i + 1} key={m}>
                    {m} {s.year}
                  </option>
                ))}
              </select>
              <Button className="primary" type="submit" disabled={!value.trim()}>
                <Send />
                Auswerten
              </Button>
            </div>
          </form>
        </section>
        {request && (
          <Response
            key={JSON.stringify([request, s.revision, model])}
            request={request}
            s={s}
            go={go}
            client={client}
            model={model}
          />
        )}
        {recent.length > 1 && (
          <section>
            <div className="row">
              <h2>Letzte Fragen</h2>
              <Button
                onClick={() => {
                  remember([])
                  input('')
                }}
              >
                Verlauf leeren
              </Button>
            </div>
            {recent.slice(1).map((x) => (
              <button
                className="listline"
                key={JSON.stringify(x)}
                onClick={() => ask(x.question, x.month)}
              >
                <History />
                <span>{x.question}</span>
                <small>{months[x.month - 1]}</small>
              </button>
            ))}
          </section>
        )}
      </div>
      <div className="stack">
        <section>
          <h2>Fragen zum Einstieg</h2>
          {Object.values(questions).map(([q]) => (
            <button key={q} className="listline example" onClick={() => ask(q)}>
              <span>{q}</span>
              <ChevronRight />
            </button>
          ))}
        </section>
        <section>
          <div className="row">
            <h2>Deine Daten</h2>
            <ShieldCheck />
          </div>
          <p>
            OpenBilanz erkennt das Thema anhand von Beispielfragen und berechnet die Antwort aus diesem
            Arbeitsbereich. Der Verlauf bleibt nur auf dieser Seite. Es werden keine Buchungen geändert.
          </p>
          <small>
            {model
              ? 'Optionales Modell nach Freigabe · ' + model
              : 'Kein externes Sprachmodell aktiviert.'}
          </small>
          <Jump text="MCP einrichten" onClick={() => go('Integrationen')} />
        </section>
      </div>
    </div>
  )
}
