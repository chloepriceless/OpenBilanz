import { fiscalFields } from '../../packages/accounting/fiscal.ts'
import { useMemo, useState } from 'react'
import { strToU8, zipSync } from 'fflate'
import {
  asText,
  company,
  journalSource,
  sections,
  statement,
  type Taxonomy,
} from '../../packages/accounting/statements.ts'
import type { State } from '../../packages/core/schema.ts'
import type { V2Record } from '../../packages/database/v2.ts'
import { Button, day, download, money } from '../../packages/ui/index.tsx'
import { cell } from '../../packages/reporting/index.ts'

type Source = { firm: V2Record; closing: V2Record }
const format = (euro: number) => money(Math.round(euro * 100))
export function JournalReport({ s }: { s: State }) {
  const [original, select] = useState(!!s.original && !s.entries.length)
  const journal = useMemo(() => journalSource(s), [s])
  if (s.profile === 'solo')
    return (
      <section>
        <h2>Einzelunternehmen</h2>
        <p>
          Die Bilanzvorlagen sind für GmbH und UG ausgelegt. Die Einnahmenüberschussrechnung findest du
          unter Betrieb.
        </p>
      </section>
    )
  return (
    <div className="stack">
      {s.original && (
        <label>
          Datenquelle
          <select
            value={original ? 'original' : 'journal'}
            onChange={(e) => select(e.target.value === 'original')}
          >
            <option value="journal">Aktuelles V3-Journal · {s.entries.length} Buchungen</option>
            <option value="original">Gespeicherter V2-Abschluss · Stand beim Import</option>
          </select>
        </label>
      )}
      <Report
        key={String(original)}
        {...(original && s.original ? s.original : journal)}
        journal={!original}
      />
    </div>
  )
}

export function Report({ firm, closing, journal = false }: Source & { journal?: boolean }) {
  const [meta, setMeta] = useState(() => company(firm))
  const [extra, setExtra] = useState<V2Record>({})
  const [edition, setEdition] = useState<Taxonomy>()
  const [error, setError] = useState('')
  const [busy, working] = useState(false)
  const report = useMemo(() => {
    try {
      return statement({ ...firm, ...meta }, { ...closing, ...extra }, edition)
    } catch {
      return null
    }
  }, [firm, closing, meta, edition, extra])
  if (!report)
    return <p role="alert">Abschluss nicht lesbar. Bitte Format, Beträge und Gliederung prüfen.</p>
  const { a, bilanz, guv, balances, xmlErrors, warnings, errors } = report
  const supplement = (extra.ebilanz ?? closing.ebilanz ?? {}) as Record<string, string>
  const opening = a.art === 'EROEFFNUNGSBILANZ'
  const filename = 'Abschluss-' + a.stichtag + '-Entwurf'
  const accountCSV = () =>
    [
      'Konto;Bezeichnung;Taxonomieposition;Saldo Soll minus Haben (EUR)',
      ...balances.map((b) =>
        [cell(b.nr), cell(b.name), cell(b.target), b.amount.toFixed(2).replace('.', ',')].join(';')
      ),
    ].join('\r\n')
  async function save(kind: 'pdf' | 'zip' | 'xml' | 'xbrl' | 'csv') {
    if (!report) return
    working(true)
    setError('')
    try {
      if (kind === 'pdf') download(await report.pdf(), filename + '.pdf', 'application/pdf')
      else if (kind === 'csv')
        download('\ufeff' + accountCSV(), 'Kontensalden.csv', 'text/csv;charset=utf-8')
      else if (kind === 'zip') {
        const files: Record<string, Uint8Array> = {
          'Abschluss-Entwurf.pdf': await report.pdf(),
          'Entwurf.xbrl': strToU8(report.xml()),
          'EBilanz-Entwurf.xml': strToU8(report.xml(true)),
          'Hinweise.txt': strToU8(
            [
              'HGB-Entwurf · Taxonomie ' + report.taxonomy,
              'Keine ERiC-Prüfung oder Übermittlung. Inhalt vor Verwendung fachlich prüfen.',
              ...warnings,
            ].join('\n')
          ),
        }
        if (balances.length) files['Kontensalden.csv'] = strToU8('\ufeff' + accountCSV())
        download(new Uint8Array(zipSync(files)), filename + '.zip', 'application/zip')
      } else if (kind === 'xbrl')
        download(report.validationXml(), filename + '-Prüfdatei.xbrl', 'application/xml')
      else download(report.xml(true), filename + '.xml', 'application/xml')
    } catch {
      setError('Export fehlgeschlagen. Prüfe den Abschluss und die Firmendaten.')
    } finally {
      working(false)
    }
  }
  return (
    <div className="statement stack">
      <section>
        <small>
          {a.erfassungsmodus === 'BUCHHALTUNG' || (!a.erfassungsmodus && a.buchungen.length)
            ? 'Journal'
            : 'Direkteingabe'}{' '}
          · {opening ? day(a.stichtag) : day(a.gjVon || '') + ' – ' + day(a.gjBis || '')} ·{' '}
          {a.groessenklasse}
          {!opening && ' · ' + a.guvVerfahren}
        </small>
        <h2>
          {opening ? 'Eröffnungsbilanz' : 'Jahresabschluss'} · {meta.name || 'Firma ergänzen'}
        </h2>
        <div className="statement-grid">
          {(
            [
              ['Aktiva', bilanz.summeAktiva],
              ['Passiva', bilanz.summePassiva],
              opening ? ['Differenz', bilanz.differenz] : ['Jahresergebnis', guv.jahresergebnis],
            ] satisfies [string, number][]
          ).map(([label, n]) => (
            <div key={label}>
              <small>{label}</small>
              <strong>{format(n)}</strong>
            </div>
          ))}
        </div>
        {errors.map((t) => (
          <p role="alert" key={t}>
            {t}
          </p>
        ))}
        {warnings.map((t) => (
          <p key={t} className="note">
            {t}
          </p>
        ))}
      </section>
      <section>
        <h3>Positionen prüfen</h3>
        {sections(a).map(({ side, name, rows }) => (
          <details key={side}>
            <summary>{name}</summary>
            {rows
              .filter((p) => report.computed[side][p.id] || p.level === 0)
              .map((p) => (
                <div className="statement-line" key={p.id}>
                  <span style={{ paddingInlineStart: p.level * 12 }}>
                    {p.nr} {p.label}
                  </span>
                  <b>{format(report.computed[side][p.id] ?? 0)}</b>
                </div>
              ))}
          </details>
        ))}
        {!!balances.length && (
          <details>
            <summary>Kontennachweis · {balances.length} Salden</summary>
            <small>Saldo in EUR · Soll minus Haben</small>
            {balances.map((b) => (
              <div className="statement-line" key={b.nr}>
                <span>
                  {b.nr} · {b.name}
                  <small>{b.target}</small>
                </span>
                <b>{format(b.amount)}</b>
              </div>
            ))}
            <Button onClick={() => save('csv')}>Kontensalden als CSV</Button>
          </details>
        )}
      </section>
      <section className="stack">
        <h3>Abschluss exportieren</h3>
        <small>
          Die folgenden Angaben gelten nur für diesen Export. Downloads sind unverschlüsselt.
        </small>
        <div className="statement-grid">
          <label>
            Firma
            <input value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} />
          </label>
          <label>
            Rechtsform
            <select
              value={meta.rechtsform}
              onChange={(e) => setMeta({ ...meta, rechtsform: e.target.value })}
            >
              <option value="">Bitte wählen</option>
              <option>GmbH</option>
              <option>gGmbH</option>
              <option>UG</option>
            </select>
          </label>
          <label>
            Steuernummer
            <input
              inputMode="numeric"
              placeholder={opening ? 'Falls bereits zugeteilt' : '13 Ziffern für XML'}
              value={meta.steuernummer}
              onChange={(e) => setMeta({ ...meta, steuernummer: e.target.value })}
            />
          </label>
          <label>
            Wirtschafts-Identifikationsnummer
            <input
              placeholder="Optional mit Unterscheidungsmerkmal"
              value={meta.wirtschaftsidnr}
              onChange={(e) => setMeta({ ...meta, wirtschaftsidnr: e.target.value })}
            />
          </label>
          {journal && (
            <label>
              Größenklasse
              <select
                value={a.groessenklasse}
                onChange={(e) => setExtra({ ...extra, groessenklasse: e.target.value })}
              >
                {['KLEINST', 'KLEIN', 'MITTEL', 'GROSS'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          )}
          {report.available.length > 0 && (
            <label>
              Taxonomie
              <select value={report.taxonomy} onChange={(e) => setEdition(e.target.value as Taxonomy)}>
                {report.available.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        <details>
          <summary>Anschrift für E-Bilanz und PDF</summary>
          <div className="statement-grid">
            {(
              [
                ['strasse', 'Straße'],
                ['plz', 'PLZ'],
                ['ort', 'Ort'],
              ] as const
            ).map(([k, label]) => (
              <label key={k}>
                {label}
                <input value={meta[k]} onChange={(e) => setMeta({ ...meta, [k]: e.target.value })} />
              </label>
            ))}
            {[
              'haftungsverhaeltnisse',
              'organkredite',
              'sonstiges',
              ...(a.groessenklasse === 'KLEINST'
                ? []
                : ['methoden', 'arbeitnehmer', 'restlaufzeit5', 'ergebnisverwendung']),
            ].map((k, i) => (
              <label key={k}>
                {
                  [
                    'Haftungsverhältnisse',
                    'Organkredite',
                    'Sonstige Angaben',
                    'Bewertungsmethoden',
                    'Arbeitnehmer im Mittel',
                    'Restlaufzeit über 5 Jahre in EUR',
                    'Ergebnisverwendung',
                  ][i]
                }
                <input
                  value={asText(a.anhang?.[k])}
                  onChange={(e) => setExtra({ ...extra, anhang: { ...a.anhang, [k]: e.target.value } })}
                />
              </label>
            ))}
          </div>
        </details>
        <details>
          <summary>E-Bilanz · Angaben für diesen Export</summary>
          <p>
            Einzelabschluss vor Ergebnisverwendung. Die Angaben gelten für den aktuellen Entwurf.
            Beträge in Euro ohne Tausendertrennzeichen eingeben.
          </p>
          {fiscalFields.map((field) => {
            const key = field.key
            if (!opening && (key === 'openingEnd' || key === 'office')) return null
            if (
              opening &&
              ['previous', 'correction', 'distribution', 'contribution', 'changes'].includes(key)
            )
              return null
            if (key === 'accounts' && a.erfassungsmodus === 'BUCHHALTUNG' && !supplement.accounts)
              return null
            const value = asText(supplement[key] ?? report.tax.form[key])
            const update = (text: string) =>
              setExtra({ ...extra, ebilanz: { ...supplement, [key]: text } })
            return (
              <label key={key}>
                {field.label}
                {'choices' in field ? (
                  <select value={value} onChange={(e) => update(e.target.value)}>
                    {Object.entries(field.choices).map(([v, t]) => (
                      <option key={v} value={v}>
                        {t}
                      </option>
                    ))}
                  </select>
                ) : 'example' in field ? (
                  <textarea
                    value={value}
                    placeholder={field.example}
                    onChange={(e) => update(e.target.value)}
                  />
                ) : (
                  <input
                    type={key === 'openingEnd' ? 'date' : 'text'}
                    value={value}
                    onChange={(e) => update(e.target.value)}
                  />
                )}
              </label>
            )
          })}
        </details>
        {!opening && !xmlErrors.length && (
          <p>
            Steuerliches Jahresergebnis im Entwurf · {format(report.tax.profit)} ·{' '}
            {report.assets.length === 1 ? '1 Spalte' : report.assets.length + ' Spalten'} im
            Anlagenspiegel
          </p>
        )}
        <p className="note">
          Entwurf zur fachlichen Prüfung. Keine ERiC-Prüfung oder Übermittlung ans Finanzamt.
        </p>
        {report.canValidate && xmlErrors.length > 0 && (
          <p className="note">
            Die lokale XBRL-Prüfdatei ist unvollständig. Ergänze die Angaben für XML und ZIP.
            {report.allowsPlaceholder && ' Für die Steuernummer enthält sie einen Platzhalter.'}
          </p>
        )}
        {report.taxonomy === '6.10' && (
          <small>Taxonomie 6.10 · Für 2026 optional, für 2027 voreingestellt. Nur Entwurf.</small>
        )}
        {xmlErrors.slice(errors.length).map((t) => (
          <small key={t}>{t}</small>
        ))}
        <div className="tools">
          <Button disabled={busy || !!errors.length} onClick={() => save('pdf')}>
            Abschluss-PDF
          </Button>
          <Button disabled={busy || !report.canValidate} onClick={() => save('xbrl')}>
            XBRL
          </Button>
          <Button disabled={busy || !!xmlErrors.length} onClick={() => save('xml')}>
            E-Bilanz-XML
          </Button>
          <Button disabled={busy || !!xmlErrors.length} className="primary" onClick={() => save('zip')}>
            Abschlusspaket (ZIP)
          </Button>
        </div>
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  )
}
