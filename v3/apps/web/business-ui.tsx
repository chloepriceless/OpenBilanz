import { useState, type FormEvent, type ReactNode } from 'react'
import { cents, today, type State, type Action } from '../../packages/core/schema.ts'
import { cell } from '../../packages/reporting/index.ts'
import type { Actor } from '../../packages/permissions/index.ts'
import type { Client } from '../../packages/sdk/index.ts'
import { readForm, errorText } from './letters.tsx'
import type { Save } from './forms.tsx'
import { download } from '../../packages/ui/index.tsx'
const number = (n: number) => String(n).replace('.', ',')
const euro = (n: number) => number(n / 100)
const amount = (v: string) => (!v || /^0([.,]00?)?$/.test(v) ? 0 : cents(v))
const dateOf = (s: State) => (today().startsWith(s.year + '-') ? today() : s.year + '-01-01')
function csv(name: string, rows: (string | number)[][]) {
  download(
    '\uFEFF' +
      rows
        .map((r) => r.map((v) => (typeof v === 'number' ? number(v) : cell(v))).join(';'))
        .join('\r\n'),
    name + '.csv',
    'text/csv;charset=utf-8'
  )
}
type Props = {
  s: State
  actor: Actor
  client?: Client
  refresh: () => Promise<void>
  go: (name: string, m?: number, key?: string) => void
  save: Save
}
type View = Props & { edit: boolean; run: (a: Action) => void }
function Form({
  children,
  submit,
}: {
  children: ReactNode
  submit: (v: Record<string, string>) => Promise<void>
}) {
  const [error, set] = useState(''),
    [busy, wait] = useState(false)
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    set('')
    wait(true)
    try {
      await submit(readForm(e.currentTarget))
    } catch (e) {
      set(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <form onSubmit={send}>
      <fieldset disabled={busy} className="stack">
        {children}
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}
function Stats({ data }: { data: Record<string, ReactNode> }) {
  return (
    <div className="job-metrics">
      {Object.entries(data).map(([k, v]) => (
        <div key={k}>
          <small>{k}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  )
}

export { Form, Stats, csv, number, dateOf, amount, euro, type View, type Props }
