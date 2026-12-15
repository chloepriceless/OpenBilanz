import { useState, useEffect, useRef } from 'react'
import { ChartNoAxesCombined, Send, Sparkles, ShieldCheck, History, ChevronRight } from 'lucide-react'
import { Button, Jump, money, Panel, day } from '../../packages/ui/index.tsx'
import type { State } from '../../packages/core/schema.ts'
import type { Client } from '../../packages/sdk/index.ts'
import { answer, questionPeriod, questions } from '../../packages/reporting/assistant.ts'
import { ByokButton, requestExplanation, useByok } from './byok.tsx'
import { providers, instruction, summaryText } from '../../packages/reporting/byok.ts'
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
      <small>{request.question}</small>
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
  const { connection, revision } = useByok()
  const label = connection ? providers[connection.provider].name + ' · ' + connection.model : model
  const controller = useRef<AbortController | undefined>(undefined)
  const [confirm, show] = useState(false),
    [busy, wait] = useState(false),
    [extra, set] = useState(''),
    [error, warn] = useState('')
  const { title, scope, facts } = report
  const preview = summaryText({ title, scope, facts })
  useEffect(() => {
    show(false)
    set('')
    warn('')
    wait(false)
    return () => {
      controller.current?.abort()
      controller.current = undefined
    }
  }, [preview, revision, s.revision, model])
  async function explain() {
    if (busy || controller.current || (!connection && (!client || !model))) return
    const action = new AbortController()
    controller.current = action
    wait(true)
    warn('')
    show(false)
    try {
      const response = connection
        ? await requestExplanation(connection, JSON.parse(preview), action.signal)
        : await client!.explain(request.question, request.month, s.revision, preview, model!)
      if (!action.signal.aborted) set(response)
    } catch (e) {
      if (!action.signal.aborted) warn((e as Error).message)
    } finally {
      if (controller.current === action) {
        controller.current = undefined
        wait(false)
      }
    }
  }
  return (
    <>
      {' '}
      {(connection || (client && model)) && !extra && (
        <Button disabled={busy} onClick={() => show(true)}>
          <Sparkles />
          {busy ? 'Erklärung wird erstellt …' : 'Mit Sprachmodell erklären'}
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
      {extra && (
        <div className="note">
          <b>KI-Erklärung · {label}</b>
          <p>{extra}</p>
          <small>Bitte mit den Kennzahlen abgleichen. KI kann sich irren.</small>
        </div>
      )}
      {confirm && (
        <Panel title="Datenfreigabe" onClose={() => show(false)}>
          <b>{label}</b>
          <p>
            Diese Kennzahlen und der Zeitraum werden einmalig zusammen mit einer allgemeinen Anweisung
            zur Erklärung an das konfigurierte Modell gesendet.{' '}
            {connection ? (
              <>
                Dein Browser sendet direkt an{' '}
                <b>{new URL(providers[connection.provider].url).hostname}</b>. Die Frage, Firmennamen
                und Einzelbuchungen bleiben auf deinem Gerät. Es können Kosten entstehen.
              </>
            ) : (
              'Der Fragetext bleibt auf deinem OpenBilanz-Server.'
            )}
          </p>
          {connection && <p>{instruction}</p>}
          <pre>{JSON.stringify(JSON.parse(preview), null, 2)}</pre>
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
  const [value, input] = useState(questions.closing[0]),
    [current, select] = useState(month),
    [recent, remember] = useState<Request[]>([])
  function ask(question: string, m = current) {
    question = question.trim() || questions.closing[0]
    const { explicit } = questionPeriod(question)
    if (explicit.length === 1 && explicit[0] >= 1 && explicit[0] <= 12) m = explicit[0]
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
              <ChartNoAxesCombined /> Zahlen auswerten
            </h2>
            <span className="pill">Lokale Analyse</span>
          </div>
          <p>
            Die Auswertung läuft auf diesem Gerät und funktioniert ohne KI-Schlüssel. Ein Monat in der
            Frage hat Vorrang vor der Auswahl.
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
              placeholder={questions.closing[0]}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  ask(value)
                }
              }}
              value={value}
              onChange={(e) => input(e.target.value)}
            />
            {!value.trim() && <small>Ohne Eingabe wird der Monatsabschluss geprüft.</small>}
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
              <Button className="primary" type="submit">
                <Send />
                Auswerten
              </Button>
            </div>
          </form>
          <div className="tools ask-shortcuts">
            <Button onClick={() => ask('Umsatz im ' + months[current - 1] + ' ' + s.year)}>
              Umsatz · {months[current - 1]}
            </Button>
            <Button onClick={() => ask('Gewinn im ' + months[current - 1] + ' ' + s.year)}>
              Ergebnis · {months[current - 1]}
            </Button>
            <Button onClick={() => ask(questions.invoices[0])}>Offene Rechnungen</Button>
          </div>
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
          <h2>Weitere Fragen</h2>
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
          {model && <small>Eigener Server · {model}</small>}
          <ByokButton />
          <Jump text="MCP einrichten" onClick={() => go('Integrationen')} />
        </section>
      </div>
    </div>
  )
}
