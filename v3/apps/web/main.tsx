import { displayEntries } from '../../packages/documents/links.ts'
import { localOptions } from './year-files/preferences.tsx'
import legacy from '../../packages/fachlogik/index.cjs'
import { fileCount } from '../../packages/database/v2.ts'
import { archiveWorkspace, independent } from '../../packages/accounting/year-files.ts'
import { ClockLink } from './job-clock.tsx'
import { version } from '../../packages/core/version.ts'
import { Business } from './business.tsx'
import { Portal } from './connections.tsx'
import { DocumentEditor } from './document-editor.tsx'
import { titles, QuoteEditor, useDocumentDrafts } from './document-drafts.ts'
import { Gauge, FilePenLine, ArrowLeft, Trash2 } from 'lucide-react'
import { Jobs } from './jobs.tsx'
import { Routing } from './distance.tsx'
import { months } from './months.ts'
import { Archive } from './archive.tsx'
import { RuleForm } from './rules.tsx'
import { Assistant } from './assistant.tsx'
import { Companies } from './companies.tsx'
import { Advisor } from './advisor.tsx'
import { Settings, useLayout } from './dashboard-settings.tsx'
import { workspaceSummary } from '../../packages/reporting/index.ts'
import { Tasks } from './tasks.tsx'
import { nextYear } from '../../packages/accounting/rollover.ts'
import { download } from '../../packages/ui/index.tsx'
import type { Transfer } from './rollover.tsx'
import { Assets } from './assets.tsx'
import { Integrations } from './integrations.tsx'
import React, { useEffect, useState, useCallback, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  LayoutDashboard,
  CreditCard,
  MessageCircle,
  FileArchive,
  ListChecks,
  Monitor,
  ClipboardList,
  ReceiptText,
  Landmark,
  Inbox,
  Paperclip,
  BookOpen,
  BarChart3,
  PanelsTopLeft,
  BriefcaseBusiness,
  Workflow,
  Plug,
  History,
  Search,
  Moon,
  Sun,
  PanelLeft,
  ChevronDown,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  ArrowRight,
  Building2,
  ShieldCheck,
  ContactRound,
  UsersRound,
  ChartNoAxesCombined,
  Percent,
} from 'lucide-react'
import { Contacts } from './contacts.tsx'
import { Team } from './team.tsx'
import { Scenarios } from './scenarios.tsx'
import { EntryDetails } from './entry.tsx'
import { Closing } from './closing.tsx'
import { Vat } from './vat.tsx'
import { Button, Panel, money } from '../../packages/ui/index.tsx'
import { demo } from '../../packages/core/demo.ts'
import { change, execute } from '../../packages/core/index.ts'
import { type Action, type Row, type Entry, type State } from '../../packages/core/schema.ts'
import { type Actor } from '../../packages/permissions/index.ts'
import { browserStore } from '../../packages/database/browser.ts'
import { api } from '../../packages/sdk/index.ts'
import { report } from '../../packages/reporting/index.ts'
import { Dashboard } from './dashboard.tsx'
import { Work } from './work.tsx'
import { Journal } from './journal.tsx'
import { V2Workspace } from './v2-workspace.tsx'
import { Workspace } from './start.tsx'
import { Plugins } from './plugins.tsx'
import { Form, kinds } from './forms.tsx'
import { ByokProvider } from './byok.tsx'
import './style.css'

const Files = React.lazy(() => import('./year-files/index.tsx').then((m) => ({ default: m.Files })))
const FileLauncher = React.lazy(() =>
  import('./year-files/index.tsx').then((m) => ({ default: m.FileLauncher }))
)
const Billing = React.lazy(() => import('./vault/billing.tsx'))
const pages = [
  ['Übersicht', LayoutDashboard, ''],
  ['Betrieb', Gauge, ''],
  ['Finanzfragen', MessageCircle, ''],
  ['Aufgaben', ListChecks, ''],
  ['Posteingang', Inbox, ''],
  ['Bank', Landmark, 'Finanzen'],
  ['Journal', BookOpen, ''],
  ['Belege', Paperclip, ''],
  ['Aufträge', ClipboardList, ''],
  ['Rechnungen', ReceiptText, ''],
  ['Kontakte', ContactRound, ''],
  ['Anlagen', Monitor, ''],
  ['Verzeichnis', BriefcaseBusiness, ''],
  ['Auswertungen', BarChart3, 'Abschluss'],
  ['Umsatzsteuer', Percent, ''],
  ['Finanzplanung', ChartNoAxesCombined, ''],
  ['Abschluss', PanelsTopLeft, ''],
  ['Jahresakten', FileArchive, ''],
  ['Kanzlei', FileArchive, ''],
  ['Firmen', Building2, 'Verwaltung'],
  ['Benutzer', UsersRound, ''],
  ['Automationen', Workflow, ''],
  ['Integrationen', Plug, ''],
  ['Protokoll', History, ''],
] as const
const personal: Actor = { name: 'Lokal', role: 'owner', tenant: 'demo' }
const fragment = new URLSearchParams(location.hash.slice(1)).get('token')
const share = new URLSearchParams(location.hash.slice(1)).get('share')
if (fragment || share) history.replaceState(null, '', location.pathname + location.search)
const prefs = (k: string) => localStorage.getItem('ob3.' + k)
const remember = (k: string, v: string) => localStorage.setItem('ob3.' + k, v)
const readKeys = () => {
  try {
    const keys: unknown = JSON.parse(prefs('accounts') || '[]')
    return Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}
const db = browserStore()
function App({ vault }: { vault?: import('./vault/client.ts').Opened }) {
  const [s, set] = useState<State>(vault?.initial ?? demo),
    [actor, setActor] = useState(vault?.actor ?? personal),
    [remote, setRemote] = useState<ReturnType<typeof api>>()
  const [fileConfig, configureFiles] = useState<import('../../packages/sdk/index.ts').FileSettings>()
  const [fileView, openFiles] = useState('')
  const archived = independent(s)
  const canOpenFiles = actor.role === 'owner' && s.profile === 'capital'
  const navigation = pages.filter(([name]) =>
    archived ? ['Jahresakten', 'Protokoll'].includes(name) : name !== 'Jahresakten' || canOpenFiles
  )
  const [native, setNative] = useState(
    !vault && new URLSearchParams(location.search).get('open') === 'v2'
  )
  function openNative() {
    setPanel('')
    setNative(true)
  }
  const [pendingReceipts, setPendingReceipts] = useState(0)
  useEffect(() => {
    if (!vault?.intake) return
    const update = (e: Event) => setPendingReceipts((e as CustomEvent<number>).detail)
    window.addEventListener('ob-inbox', update)
    return () => window.removeEventListener('ob-inbox', update)
  }, [vault])
  const [changed, markChanged] = useState(false)
  useEffect(() => {
    if (!vault) return
    const warn = () => markChanged(true)
    window.addEventListener('ob-vault-changed', warn)
    return () => window.removeEventListener('ob-vault-changed', warn)
  }, [vault])
  const [linkTarget, setTarget] = useState<string>()
  const [focusedDoc, focusDoc] = useState<string>()
  const [routing, enableRouting] = useState(false)
  const [model, setModel] = useState<string>()
  const [annual, toggleAnnual] = useState(false)
  const [guide, move] = useState(-1)
  function selectMonth(m: number) {
    if (m !== month) move(-1)
    chooseMonth(m)
  }
  const [month, chooseMonth] = useState(new Date().getMonth() + 1)
  const [page, setPage] = useState(
      vault?.billing && location.hash === '#abrechnung' ? 'Abrechnung' : 'Übersicht'
    ),
    [panel, setPanel] = useState(''),
    [entry, details] = useState<Entry>(),
    [bank, bankRow] = useState<Row>(),
    [doc, setDoc] = useState<string>()
  const [error, setError] = useState(''),
    [notice, tell] = useState(''),
    [dark, darken] = useState(prefs('dark') === '1'),
    [expert, mode] = useState(prefs('expert') === '1')
  const [search, query] = useState(''),
    [filters, filter] = useState({ month: 0, search: '', onlyMissing: false })
  const scope = JSON.stringify([
    vault ? 'vault' : remote ? 'server' : 'local',
    actor.accessId ?? actor.name,
    actor.tenant,
  ])
  const config = useLayout(scope, !remote && !vault)
  const epoch = useRef(0)
  // Ein später eintreffender Lesezugriff darf einen neueren Stand nicht ersetzen.
  const refreshId = useRef(0)
  const [accounts, listAccounts] = useState<string[]>([])
  useEffect(() => {
    if (vault || panel !== 'Arbeitsbereich') return
    db.keys()
      .then((keys) => {
        listAccounts(keys)
        remember('accounts', JSON.stringify(keys))
      })
      .catch(() => listAccounts(readKeys()))
  }, [vault, panel])
  const loadCompanies = useCallback(async () => {
    if (remote) return remote.list()
    const result = [workspaceSummary(s, actor)]
    for (const tenant of await db.keys()) {
      if (tenant === actor.tenant) continue
      const state = await db.read(tenant).catch(() => null)
      if (state) result.push(workspaceSummary(state, { tenant, role: 'owner' }))
    }
    return result
  }, [s, actor, remote])
  const [collapsed, fold] = useState(false),
    [mobile, menu] = useState(false)
  const isDemo = !vault && !remote && actor.tenant === 'demo'
  const saving = useRef(false)
  const approve = ['owner', 'approve'].includes(actor.role)
  const go = useCallback((target: string, month = 0, search = '') => {
    if (vault && ['Firmen', 'Benutzer'].includes(target)) return vault.exit()
    if (target === 'Angebote') {
      target = 'Rechnungen'
      search = '!follow'
    }
    const missing = target === 'Fehlende Belege'
    setPage(missing ? 'Journal' : target)
    filter({ search, month, onlyMissing: missing })
    focusDoc(undefined)
    setTarget(undefined)
    menu(false)
    setPanel('')
    setError('')
    window.scrollTo(0, 0)
  }, [])
  useEffect(() => {
    if (vault?.billing && location.hash === '#abrechnung')
      history.replaceState(null, '', location.pathname + location.search)
  }, [vault])
  const desk = useDocumentDrafts(s, JSON.stringify([scope, actor.role]), !remote && !vault, go)
  const editing = page === 'Dokument' && actor.role !== 'read' ? desk.draft : undefined
  const pickMonth = useCallback((m: number) => go('Journal', m), [go])
  function show(kind: string, row?: Row, document?: string) {
    setError('')
    if (vault && kind === 'Arbeitsbereich') return vault.exit()
    bankRow(row)
    setDoc(document)
    query('')
    menu(false)
    if (kind === 'Rechnung') desk.start({ kind: 'invoice' })
    else setPanel(kind)
  }
  function inspect(e: Entry) {
    details(displayEntries(s).find((row) => row.id === e.id) ?? e)
    show('Buchungsdetails')
  }
  async function open(key: string, initial?: State) {
    const request = ++epoch.current
    if (initial) {
      await db.save(key, null, initial)
      remember('accounts', JSON.stringify([...new Set([...readKeys(), key])]))
    }
    const current = key === 'demo' ? demo() : await db.read(key)
    if (request !== epoch.current) return
    if (!current) throw Error('Arbeitsbereich nicht gefunden')
    refreshId.current++
    remember('active', key)
    tell('')
    toggleAnnual(false)
    move(-1)
    setRemote(undefined)
    setModel(undefined)
    set(current)
    setActor({ ...personal, tenant: key })
    go(independent(current) ? 'Jahresakten' : 'Übersicht')
  }
  const transfer: Transfer = {
    mode: vault ? 'vault' : remote ? 'server' : isDemo ? 'demo' : 'local',
    async run() {
      if (actor.role !== 'owner') throw Error('Keine Berechtigung')
      const next = nextYear(s, actor.name)
      if (vault) return vault.rollover(next)
      if (remote) {
        const latest = await remote.load()
        if (latest.state.revision !== s.revision || latest.actor.tenant !== actor.tenant)
          throw Error('Stand geändert. Bitte neu laden.')
        download(JSON.stringify(next), 'OpenBilanz-' + next.year + '.json')
        return
      }
      if (isDemo) {
        set(next)
        toggleAnnual(false)
        go('Übersicht')
      } else {
        const key =
          actor.tenant.split(' · ')[0] + '-' + next.year + ' · ' + s.company + ' · ' + next.year
        if (await db.read(key))
          throw Error('Das Folgejahr existiert bereits. Über den Arbeitsbereich wechseln.')
        await db.save(key, null, next, { tenant: actor.tenant, revision: s.revision })
        remember('accounts', JSON.stringify([...new Set([...readKeys(), key])]))
        await open(key)
      }
      selectMonth(1)
    },
  }
  const connect = (token: string) => activate(api(token))
  async function activate(client: ReturnType<typeof api>) {
    const request = ++epoch.current
    const response = await client.load()
    if (request !== epoch.current) return
    refreshId.current++
    tell('')
    setActor(response.actor)
    set(response.state)
    toggleAnnual(false)
    move(-1)
    setModel(response.model)
    enableRouting(!!response.routing)
    configureFiles(response.files)
    openFiles(response.files?.context ? 'restore' : '')
    setRemote(client.select(response.actor.tenant))
    go(independent(response.state) || response.files?.context ? 'Jahresakten' : 'Übersicht')
  }
  async function readWorkspace() {
    if (isDemo) return s
    if (saving.current) return
    const request = epoch.current
    const read = ++refreshId.current
    const current = () => request === epoch.current && read === refreshId.current
    // Beim Tresor setzt schon load() den Bezugsstand der nächsten Speicherung.
    if (vault) saving.current = true
    try {
      const response = await remote?.load()
      const result = vault
        ? await vault.load()
        : response
          ? response.state
          : await db.read(actor.tenant)
      if (current() && result) {
        if (response) {
          setActor(response.actor)
          setModel(response.model)
          enableRouting(!!response.routing)
          configureFiles(response.files)
        }
        set(result)
        setError('')
        markChanged(false)
        tell('Aktualisiert')
        return result
      }
    } finally {
      if (vault) saving.current = false
    }
  }
  async function refresh() {
    const request = epoch.current
    const read = readWorkspace()
    const id = refreshId.current
    try {
      await read
    } catch {
      if (request === epoch.current && id === refreshId.current)
        setError('Verbindung prüfen. Der gespeicherte Stand wurde nicht verändert.')
    }
  }
  useEffect(() => {
    const key = prefs('active')
    if (!vault) {
      if (fragment) {
        if (
          window.confirm(
            'Mit dem privaten Server dieser Adresse verbinden und dessen Arbeitsbereich öffnen?'
          )
        )
          connect(fragment).catch(() => show('Arbeitsbereich'))
        else show('Arbeitsbereich')
      } else if (location.search.includes('server')) show('Arbeitsbereich')
      else if (key && key !== 'demo')
        open(key).catch(() => setError('Lokaler Arbeitsbereich nicht verfügbar. Beispiel geöffnet.'))
    }
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[data-year-files]')) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!document.querySelector('.v2-workspace')) show('Suche')
      }
      if (e.key === 'Escape') menu(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    remember('dark', dark ? '1' : '0')
  }, [dark])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => tell(''), 3200)
    return () => clearTimeout(id)
  }, [notice])
  async function save(a: Action, onSaved?: (next: State) => void) {
    if (saving.current) throw Error('Eine Änderung wird noch gespeichert. Bitte erneut versuchen.')
    const request = epoch.current
    refreshId.current++
    saving.current = true
    try {
      const next = vault
        ? await vault.save(s, a)
        : remote
          ? await remote.submit(s.revision, a)
          : isDemo
            ? change(s, a, actor)
            : await execute(db, actor, s.revision, a)
      if (request !== epoch.current) throw Error('Arbeitsbereich gewechselt. Bitte Stand prüfen.')
      if (vault && actor.role === 'draft') {
        setPanel('')
        setError('')
        tell(
          'Vorschlag an den Inhaber übermittelt. Der Firmenstand bleibt bis zur Übernahme unverändert.'
        )
        return
      }
      set(next)
      onSaved?.(next)
      setPanel('')
      setError('')
      tell('Änderung übernommen')
      if (
        [
          'booking',
          'learnedBatch',
          'prepareBank',
          'prepareInvoices',
          'convertQuote',
          'billJob',
          'bank',
          'rule',
          'invoice',
          'depreciate',
          'schedule',
        ].includes(a.type)
      )
        go('Posteingang')
      if (a.type === 'document' || a.type === 'documents') {
        go('Belege')
        focusDoc(next.documents.at(-1)?.id)
        setTarget(linkTarget)
      }
      if (a.type === 'item') go('Verzeichnis')
    } finally {
      saving.current = false
    }
  }
  function doIt(a: Action) {
    save(a).catch((e) => setError(e.message))
  }
  const available = kinds.filter((k) => approve || !['Position', 'Beleg'].includes(k))
  const fileFeatures =
    canOpenFiles && !isDemo && (page === 'Abschluss' || page === 'Kanzlei')
      ? (remote ? fileConfig?.options : localOptions())?.features
      : undefined
  const receipts = fileFeatures && legacy.receipts.fromFeatures(fileFeatures)
  if (fileView && canOpenFiles)
    return (
      <React.Suspense fallback={<p>Jahresakten werden geöffnet …</p>}>
        <Files
          vies={remote?.vies}
          options={remote ? fileConfig?.options : undefined}
          restore={fileView === 'restore' ? fileConfig?.context : undefined}
          remember={remote?.remember}
          key={scope}
          s={s}
          initial={fileView}
          label={
            isDemo
              ? 'Beispiel · flüchtig'
              : vault
                ? 'V3 · Tresor'
                : remote
                  ? 'V3 · Server'
                  : 'V3 · lokal'
          }
          save={save}
          reload={readWorkspace}
          exit={() => openFiles('')}
        />
      </React.Suspense>
    )
  const links = navigation.map(([name, Icon, group]) => (
    <React.Fragment key={name}>
      {group && <div className="group">{group}</div>}
      {name === 'Rechnungen' &&
        actor.role !== 'read' &&
        desk.drafts.map((d) => {
          const label = d.kind === 'quote' ? 'Angebot fortsetzen' : 'Rechnung fortsetzen'
          const detail = d.fields.customer || d.fields.number || d.fields.description
          return (
            <button
              key={d.id}
              className="draft-jump"
              aria-label={label}
              title={[label, detail].filter(Boolean).join(' · ')}
              aria-current={editing?.id === d.id ? 'page' : undefined}
              onClick={() => desk.resume(d)}
            >
              <FilePenLine />
              <span>
                {label}
                {detail && <small>{detail}</small>}
              </span>
            </button>
          )
        })}
      <button title={name} onClick={() => go(name)} aria-current={page === name ? 'page' : undefined}>
        <Icon />
        <span>{name}</span>
        {name === 'Belege' && pendingReceipts > 0 && (
          <em aria-hidden="true" title="Ungeprüfte Zustellungen">
            {pendingReceipts}
          </em>
        )}
        {name === 'Posteingang' && s.drafts.length > 0 && <em>{s.drafts.length}</em>}
      </button>
    </React.Fragment>
  ))
  const shell = (
    <div className={'shell ' + (collapsed ? 'collapsed ' : '') + (mobile ? 'opened' : '')}>
      {mobile && (
        <button className="backdrop" aria-label="Menü schließen" onClick={() => menu(false)} />
      )}
      <aside>
        <button className="brand" onClick={() => go(archived ? 'Jahresakten' : 'Übersicht')}>
          <img alt="OpenBilanz" src={collapsed && !mobile ? './favicon.png' : './marke.png'} />
        </button>
        <button
          className="firm"
          title={vault ? 'Firmen und Konto' : 'Arbeitsbereich'}
          onClick={() => show('Arbeitsbereich')}
        >
          <i>{s.company[0]}</i>
          <span>
            {s.company}
            <small>Geschäftsjahr {s.year}</small>
          </span>
          <ChevronDown />
        </button>
        <nav>
          {links}
          {vault?.billing && (
            <button
              title="Abrechnung"
              onClick={() => go('Abrechnung')}
              aria-current={page === 'Abrechnung' ? 'page' : undefined}
            >
              <CreditCard />
              <span>Abrechnung</span>
            </button>
          )}
        </nav>
        <div className="foot">
          <button onClick={() => show('Arbeitsbereich')}>
            <ShieldCheck />
            <span>
              {vault
                ? vault.local
                  ? 'Lokaler Tresor'
                  : 'Firmen und Konto'
                : isDemo
                  ? 'Beispielmodus'
                  : remote
                    ? 'Server · ' + actor.name
                    : 'Lokal im Browser'}
              <small>OpenBilanz {version}</small>
            </span>
          </button>
          <small>
            <a href="./notices.txt" target="_blank" rel="noreferrer">
              Lizenzen
            </a>
          </small>
          {location.hostname === 'openbilanz.de' && (
            <small>
              <a href="/impressum">Impressum</a> · <a href="/datenschutz">Datenschutz</a> ·{' '}
              <a href="/haftungsausschluss">Haftungsausschluss</a>
            </small>
          )}
        </div>
      </aside>
      <div className="area">
        <header>
          <Button
            className="plain"
            aria-label="Menü"
            onClick={() => (matchMedia('(max-width: 930px)').matches ? menu(true) : fold(!collapsed))}
          >
            <PanelLeft />
          </Button>
          <button className="search" onClick={() => show('Suche')}>
            <Search />
            Suchen …<kbd>⌘ K</kbd>
          </button>
          <div className="tools">
            {vault && (
              <Button onClick={vault.lock} aria-label="Sperren">
                <ShieldCheck />
              </Button>
            )}
            {!isDemo && (
              <Button aria-label="Aktualisieren" className="plain" onClick={refresh}>
                <RefreshCw />
              </Button>
            )}
            <Button aria-label="Farbschema" className="plain" onClick={() => darken(!dark)}>
              {dark ? <Sun /> : <Moon />}
            </Button>
            <Button aria-label="Darstellung" className="plain" onClick={() => show('Darstellung')}>
              <SlidersHorizontal />
            </Button>
            {!archived && actor.role !== 'read' && (
              <Button className="primary" onClick={() => show('Neu')}>
                <Plus />
                Neu
              </Button>
            )}
          </div>
        </header>
        <main key={scope}>
          {vault && changed && (
            <div className="demo" role="status">
              Auf einem anderen Gerät liegt ein neuerer Stand vor. Sichere offene Eingaben vor dem
              Aktualisieren.<button onClick={refresh}>Aktualisieren</button>
            </div>
          )}
          {isDemo && (
            <div className="demo">
              <span>
                Beispielmodus · Änderungen sind flüchtig.{' '}
                <button className="underline" onClick={openNative}>
                  V2-Datei öffnen
                </button>
              </span>
              <button onClick={() => show('Arbeitsbereich')}>
                Eigene Firma öffnen <ArrowRight />
              </button>
            </div>
          )}
          <div className="row heading">
            <div>
              <small>
                {(remote || vault) && actor.role === 'read' ? 'Lesezugriff · ' : ''}
                {archived ? fileCount(s.yearFiles!) : s.company + ' / ' + s.year}
              </small>
              <h1>
                {archived && page !== 'Protokoll'
                  ? 'Jahresakten'
                  : editing
                    ? titles[editing.kind]
                    : page === 'Übersicht'
                      ? 'Finanzübersicht'
                      : page}
              </h1>
            </div>
            {approve && !editing && page !== 'Aufträge' && page !== 'Abrechnung' && (
              <ClockLink s={s} open={(id) => go('Aufträge', 0, id)} />
            )}
            {editing && (
              <div className="tools document-actions">
                {desk.drafts.some((d) => d.id === editing.id) && (
                  <>
                    <small>
                      {remote || vault
                        ? 'Im Arbeitsspeicher'
                        : desk.temporary
                          ? 'Nur bis zum Neuladen gespeichert'
                          : 'In diesem Tab gespeichert'}
                    </small>
                    <Button
                      onClick={() => {
                        if (window.confirm('Diesen Zwischenstand endgültig verwerfen?')) {
                          desk.clear()
                          desk.back()
                        }
                      }}
                    >
                      <Trash2 />
                      Entwurf verwerfen
                    </Button>
                  </>
                )}
                <Button onClick={desk.back}>
                  <ArrowLeft />
                  Zurück
                </Button>
              </div>
            )}
            {page === 'Übersicht' && (
              <div className="tools">
                <Button onClick={() => show('Darstellung')}>
                  <SlidersHorizontal />
                  Anpassen
                </Button>
                <Button onClick={() => show('Arbeitsbereich')}>
                  <Building2 />
                  {s.year}
                  <ChevronDown />
                </Button>
              </div>
            )}
          </div>
          {guide >= 0 && page !== 'Abschluss' && (
            <div className="row guide-back">
              <b>
                Monatsabschluss · {months[month - 1]} {s.year} · Schritt {guide + 1} von 5
              </b>
              <div className="tools">
                <Button
                  onClick={() => {
                    toggleAnnual(false)
                    go('Abschluss')
                  }}
                >
                  Prüfung fortsetzen
                </Button>
                <Button onClick={() => move(-1)}>Beenden</Button>
              </div>
            </div>
          )}
          {vault && actor.role === 'draft' && (
            <div className="demo">
              Entwurfszugriff · Vorschläge gehen zur Prüfung an den Inhaber. Du findest sie unter „Meine
              Firmen“.
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {editing ? (
            <DocumentEditor
              key={editing.id}
              s={s}
              draft={editing}
              approve={approve}
              change={desk.update}
              save={async (a) => {
                await save(a)
                desk.clear()
                if (a.type === 'quote') desk.back()
              }}
            />
          ) : page === 'Abrechnung' && vault?.billing ? (
            <React.Suspense fallback={<p role="status">Abrechnung wird geladen …</p>}>
              <Billing call={vault.billing} />
            </React.Suspense>
          ) : page === 'Jahresakten' || (archived && page !== 'Protokoll') ? (
            canOpenFiles ? (
              <React.Suspense fallback={<p>Jahresakten laden …</p>}>
                <FileLauncher local={!remote && !isDemo} s={s} open={openFiles} />
              </React.Suspense>
            ) : (
              <p>Jahresakten können durch die Inhaberin oder den Inhaber geöffnet werden.</p>
            )
          ) : page === 'Übersicht' ? (
            <Dashboard s={s} choose={pickMonth} go={go} details={inspect} layout={config.layout} />
          ) : page === 'Betrieb' ? (
            <Business
              key={scope}
              s={s}
              save={save}
              go={go}
              actor={actor}
              client={remote}
              refresh={refresh}
            />
          ) : page === 'Finanzfragen' ? (
            <Assistant
              s={s}
              month={month}
              model={model}
              client={remote}
              go={(target, m) => {
                if (target === 'Abschluss') {
                  if (m) selectMonth(m)
                  toggleAnnual(false)
                }
                go(target, m)
              }}
            />
          ) : page === 'Firmen' ? (
            <Companies
              user={actor.accessId ?? actor.name}
              active={actor.tenant}
              remote={!!remote}
              list={loadCompanies}
              enter={(key) => (remote ? activate(remote.select(key)) : open(key))}
              create={() => show('Arbeitsbereich')}
            />
          ) : page === 'Kanzlei' ? (
            <Advisor
              receipts={receipts}
              key={JSON.stringify([scope, s.company, s.year])}
              owner={actor.role === 'owner'}
              archive={() => go('Belege')}
              s={s}
              month={month}
              close={(m) => {
                toggleAnnual(!m)
                if (m) selectMonth(m)
                go('Abschluss')
              }}
            />
          ) : page === 'Aufgaben' ? (
            <Tasks
              s={s}
              approve={approve}
              save={save}
              go={(target) => {
                if (target === 'Abschluss') toggleAnnual(true)
                go(target)
              }}
            />
          ) : page === 'Belege' ? (
            <Archive
              key={scope}
              save={save}
              intake={vault?.intake}
              month={filters.month}
              focus={focusedDoc}
              target={displayEntries(s).find(
                (e) => e.id === linkTarget && !e.document && !e.proof && !e.reversalOf
              )}
              cancel={() => setTarget(undefined)}
              s={s}
              show={show}
              canDraft={actor.role !== 'read'}
              approve={approve}
              inspect={inspect}
              doIt={doIt}
            />
          ) : page === 'Aufträge' ? (
            <Jobs
              key={scope + filters.search}
              s={s}
              save={save}
              approve={approve}
              focus={filters.search}
              go={(target, id) => go(target, 0, id)}
            />
          ) : page === 'Kontakte' ? (
            <Contacts
              open={(id) => go('Rechnungen', 0, id)}
              key={scope}
              s={s}
              save={save}
              approve={approve}
              start={
                actor.role !== 'read'
                  ? (c) => {
                      desk.start({ kind: 'invoice', partner: c })
                    }
                  : undefined
              }
            />
          ) : page === 'Benutzer' ? (
            <Team key={scope} client={remote} actor={actor} open={() => show('Arbeitsbereich')} />
          ) : page === 'Finanzplanung' ? (
            <Scenarios key={scope} s={s} approve={approve} save={save} />
          ) : page === 'Journal' ? (
            <Journal key={JSON.stringify(filters)} s={s} {...filters} choose={inspect} />
          ) : page === 'Anlagen' ? (
            <Assets canDraft={actor.role !== 'read'} s={s} approve={approve} doIt={doIt} show={show} />
          ) : page === 'Abschluss' ? (
            <Closing
              key={scope}
              receipts={receipts}
              client={remote}
              model={model}
              step={guide}
              move={move}
              transfer={actor.role === 'owner' && vault?.canRollover !== false ? transfer : undefined}
              annual={annual}
              toggle={(value) => {
                if (value) move(-1)
                toggleAnnual(value)
              }}
              s={s}
              approve={approve}
              owner={actor.role === 'owner'}
              save={save}
              go={go}
              month={month}
              select={selectMonth}
            />
          ) : page === 'Umsatzsteuer' ? (
            <Vat key={scope} s={s} owner={actor.role === 'owner'} save={save} inspect={inspect} />
          ) : page === 'Integrationen' ? (
            <Integrations
              s={s}
              actor={remote ? actor : undefined}
              month={month}
              select={selectMonth}
              open={() => show('Arbeitsbereich')}
              team={() => go('Benutzer')}
              closing={() => {
                toggleAnnual(false)
                go('Abschluss')
              }}
            />
          ) : (
            <Work
              openJob={(id) => go('Aufträge', 0, id)}
              focus={filters.search}
              canDraft={actor.role !== 'read'}
              save={save}
              s={s}
              page={page}
              approve={approve}
              month={filters.month}
              reset={() => go(page)}
              doIt={doIt}
              show={show}
            />
          )}
          {!vault && page === 'Auswertungen' && (
            <Plugins key={scope} s={s} space={remote ? scope : 'local' + actor.tenant} />
          )}
        </main>
      </div>
      {native && !vault && (
        <V2Workspace
          archive={async (book) => {
            if (
              remote &&
              !confirm(
                'Serveransicht verlassen und alle Jahresakten lokal in diesem Browser speichern?'
              )
            )
              return
            const next = archiveWorkspace(book)
            await open('Jahresakten · ' + next.company + ' · ' + crypto.randomUUID(), next)
            setNative(false)
            if (new URLSearchParams(location.search).get('open') === 'v2')
              history.replaceState(null, '', location.pathname)
          }}
          close={() => {
            setNative(false)
            if (new URLSearchParams(location.search).get('open') === 'v2')
              history.replaceState(null, '', location.pathname)
          }}
        />
      )}
      {notice && <div role="status">{notice}</div>}
      {panel && (
        <Panel title={panel} onClose={() => setPanel('')}>
          {!vault && panel === 'Arbeitsbereich' && (
            <Workspace
              openNative={openNative}
              changeProfile={!archived && actor.role === 'owner' && !isDemo ? save : undefined}
              s={isDemo ? undefined : s}
              accounts={accounts}
              rescue={db.rescue}
              server={!!remote}
              open={open}
              connect={connect}
            />
          )}
          {panel === 'Neu' &&
            available.map((k) => (
              <Button key={k} onClick={() => show(k)}>
                {k}
                <ArrowRight />
              </Button>
            ))}
          {panel === 'Regel' && <RuleForm s={s} save={save} />}
          {panel !== 'Regel' && kinds.includes(panel) && (
            <Form s={s} row={bank} doc={doc} kind={panel} save={save} initialMode={expert} />
          )}
          {panel === 'Darstellung' && (
            <>
              <Settings {...config} />
              <h3>Buchhaltung</h3>
              <label className="check">
                <input
                  type="checkbox"
                  checked={expert}
                  onChange={() => {
                    remember('expert', expert ? '0' : '1')
                    mode(!expert)
                  }}
                />
                Soll und Haben standardmäßig anzeigen
              </label>
            </>
          )}
          {panel === 'Buchungsdetails' && entry && (
            <EntryDetails
              key={entry.id}
              s={s}
              entry={entry}
              approve={approve}
              save={save}
              inspect={inspect}
              archive={() => {
                go('Belege')
                focusDoc(entry.document)
                if (approve) setTarget(entry.id)
              }}
            />
          )}
          {panel === 'Suche' && (
            <>
              <input
                aria-label="Suchen"
                placeholder="Seite, Konto oder Buchung"
                value={search}
                onChange={(e) => query(e.target.value)}
              />
              {navigation
                .filter(([p]) => p.toLowerCase().includes(search.toLowerCase()))
                .map(([p, Icon]) => (
                  <Button key={p} onClick={() => go(p)}>
                    <Icon />
                    {p}
                  </Button>
                ))}
              {search && (
                <>
                  <Button onClick={() => go('Journal', 0, search)}>Im Journal suchen</Button>
                  {report(s, { search })
                    .slice(0, 8)
                    .map((e) => (
                      <Button key={e.id} onClick={() => inspect(e)}>
                        {e.text} · {money(e.cents)}
                      </Button>
                    ))}
                </>
              )}
            </>
          )}
        </Panel>
      )}
    </div>
  )
  return (
    <Routing.Provider value={routing ? remote?.route : undefined}>
      <QuoteEditor.Provider
        value={({ source, convert }) => desk.start({ kind: convert ? 'convert' : 'quote', source })}
      >
        <ByokProvider key={scope} label={s.company + ' · ' + s.year} store={vault?.byok}>
          {shell}
        </ByokProvider>
      </QuoteEditor.Provider>
    </Routing.Provider>
  )
}
const root = createRoot(document.getElementById('root')!)
const hosted = !!document.querySelector('meta[name=ob-vault]')
const params = new URLSearchParams(location.search)
if (!fragment && !share && !params.has('tresor') && (params.has('beispiel') || params.has('demo'))) {
  const Example = React.lazy(() =>
    import('./year-files/index.tsx').then((m) => ({ default: m.Example }))
  )
  root.render(
    <React.Suspense fallback={<p>Beispiel wird geladen …</p>}>
      <Example multi={params.has('demo')} />
    </React.Suspense>
  )
} else if (hosted || params.has('tresor')) {
  const Secure = React.lazy(() => import('./vault/index.tsx'))
  root.render(
    <React.Suspense fallback={<p>Tresor wird geladen …</p>}>
      <Secure App={App} localOnly={!hosted} />
    </React.Suspense>
  )
} else root.render(share ? <Portal token={share} /> : <App />)
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.pathname.startsWith('/app/'))
  navigator.serviceWorker
    .register('./sw.js?v=3', { scope: './', updateViaCache: 'none' })
    .catch(() => {})
