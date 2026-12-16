import { useEffect, useRef, useState } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import { version } from '../../../packages/core/version.ts'
import type { State } from '../../../packages/core/schema.ts'
import { independent, type FileAction } from '../../../packages/accounting/year-files.ts'
import { fileStore } from './store.ts'
import layout from './layout.html?raw'
import style from './layout.css?raw'
import { mount } from 'virtual:year-files'

const links = [
  ['start', 'Alle Jahresakten'],
  ['buchhaltung', 'Buchhaltung und DATEV'],
  ['editor', 'Bilanz und GuV'],
  ['rechnungen', 'Rechnungen und ZUGFeRD'],
  ['anlagen', 'Anlagenverzeichnis'],
  ['bwa', 'BWA'],
  ['steuer', 'Steuerberechnung'],
  ['ustva', 'Umsatzsteuer'],
  ['kapst', 'Kapitalertragsteuer'],
  ['fristen', 'Fristen und Pflichten'],
  ['ebilanz', 'E-Bilanz'],
  ['offenlegung', 'Offenlegung'],
  ['druck', 'Druckansicht'],
  ['stammdaten', 'Unternehmensdaten'],
  ['kunden', 'Kunden'],
  ['verfahrensdoku', 'Verfahrensdokumentation'],
  ['beschluesse', 'Gesellschafterbeschlüsse'],
  ['hilfe', 'Buchungshilfe'],
  ['glossar', 'Glossar'],
  ['fx', 'Währungsrechner'],
]
type Props = {
  vies?: (ustid: string) => Promise<unknown>
  s: State
  label: string
  save: (a: FileAction, cb: (s: State) => void) => Promise<void>
  exit: () => void
}
export function FileLauncher({ s, open }: { s: State; open: (key: string) => void }) {
  return (
    <section className="stack">
      <h2>{independent(s) ? 'Vollständiger Bestand' : 'Finanzbuchhaltung und Jahresabschluss'}</h2>
      <p>
        {independent(s)
          ? 'Dieser Arbeitsbereich führt alle übernommenen Mandanten und Geschäftsjahre. Wähle Firma und Abschluss in der Jahresakte.'
          : 'Das aktuelle Geschäftsjahr verwendet das V3-Journal. Weitere Abschlüsse, abweichende Geschäftsjahre und Eröffnungsbilanzen führst du hier in eigenen Akten.'}
      </p>
      <div className="tools">
        {links.map(([key, name]) => (
          <Button key={key} className={key === 'start' ? 'primary' : ''} onClick={() => open(key)}>
            {name}
          </Button>
        ))}
      </div>
      <p className="note">
        Die OBZ-Datei sichert die Jahresakten. Verwende für den gesamten Arbeitsbereich einschließlich
        aller V3-Belege und Aufträge die V3-Sicherung.
      </p>
    </section>
  )
}

export function Files({ s, label, save, exit, initial, vies }: Props & { initial: string }) {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef({ s, save, exit })
  latest.current = { s, save, exit }
  const [error, warn] = useState('')
  useEffect(() => {
    const el = host.current!
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
    const control = new AbortController()
    const { signal } = control
    root.innerHTML = '<style>' + style + '</style><div class="workspace">' + layout + '</div>'
    // Scope all selectors, shortcuts and dialogs to the mounted editor.
    const scope = {
      get activeElement() {
        return root.activeElement ?? el
      },
      body: root.querySelector('.workspace'),
      head: document.head,
      querySelector: root.querySelector.bind(root),
      querySelectorAll: root.querySelectorAll.bind(root),
      getElementById: root.getElementById.bind(root),
      addEventListener: root.addEventListener.bind(root),
      createDocumentFragment: document.createDocumentFragment.bind(document),
      createElement: document.createElement.bind(document),
    }
    let revision = s.revision
    const store = fileStore(s, label, async (a) => {
      const live = latest.current
      if (signal.aborted || live.s.revision !== revision)
        throw Error('Stand geändert. Jahresakten erneut öffnen.')
      let result: State | undefined
      await live.save(a, (next) => {
        result = next
      })
      if (!result) throw Error('Speicherung nicht bestätigt.')
      revision = result.revision
      return result
    })
    const stop = () => {
      if (!store.saving() && !signal.aborted) latest.current.exit()
    }
    mount(scope, { ...store, vies }, stop, signal, version, initial).catch((e) => {
      if (!signal.aborted) warn(e.message)
    })
    return () => {
      control.abort()
      root.replaceChildren()
    }
  }, [])
  if (error)
    return (
      <section>
        <p role="alert">{error}</p>
        <Button onClick={exit}>Zurück</Button>
      </section>
    )
  return <div ref={host} data-year-files="" />
}
