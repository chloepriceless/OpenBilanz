import { useState } from 'react'
import { Clipboard, ShieldCheck, ArrowRight } from 'lucide-react'
import { closingReport } from '../../packages/reporting/closing.ts'
import type { State } from '../../packages/core/schema.ts'
import type { Actor } from '../../packages/permissions/index.ts'
import { Button } from '../../packages/ui/index.tsx'
import { months } from './months.ts'

function Copy({ text }: { text: string }) {
  const [label, set] = useState('Kopieren')
  return (
    <Button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          set('Kopiert')
        } catch {
          set('Bitte manuell kopieren')
        }
      }}
    >
      <Clipboard />
      {label}
    </Button>
  )
}
export function Integrations({
  s,
  actor,
  month,
  select,
  open,
  team,
  closing,
}: {
  s: State
  actor?: Actor
  month: number
  select: (m: number) => void
  open: () => void
  team: () => void
  closing: () => void
}) {
  const report = closingReport(s, month),
    status = report.months[0]
  const prompt =
    'Prüfe mit check_closing den Monat ' +
    month +
    ' im Jahr ' +
    s.year +
    '. Zeige mir offene Bankumsätze und Entwürfe als Anzahl. Liste mit find_missing_documents die Buchungen ohne Beleg für diesen Monat auf. Nimm keine Änderungen vor.'
  return (
    <div className="closing-grid">
      <div className="stack">
        <section>
          <div className="row">
            <h2>Monatsprüfung mit MCP</h2>
            <span className="pill">Lesezugriff</span>
          </div>
          <p>
            So würde OpenBilanz auf eine Anfrage für diesen Arbeitsbereich antworten. Die Vorschau läuft
            lokal und sendet keine Daten an eine KI.
          </p>
          <div className="tools">
            <select
              aria-label="Monat der MCP-Vorschau"
              value={month}
              onChange={(e) => select(+e.target.value)}
            >
              {months.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m} {s.year}
                </option>
              ))}
            </select>
            <Button onClick={closing}>
              Zum Monatsabschluss <ArrowRight />
            </Button>
          </div>
          <div className="block">
            <small>Beispiel für deinen Assistenten</small>
            <p>{prompt}</p>
            <Copy key={prompt} text={prompt} />
          </div>
          <div className="row">
            <b>check_closing</b>
            <code>{JSON.stringify({ month })}</code>
          </div>
          <div className="listline">
            <span>Offene Bankumsätze</span>
            <b>{status.unmatched}</b>
          </div>
          <div className="listline">
            <span>Entwürfe im Monat</span>
            <b>{status.drafts}</b>
          </div>
          <div className="listline">
            <span>Fehlende Belege</span>
            <b>{status.missing}</b>
          </div>
          <details>
            <summary>Vollständige Antwort als JSON</summary>
            <p>
              Die ersten Felder betreffen das Geschäftsjahr. Unter months folgt der ausgewählte Monat.
              Geldbeträge sind in Cent angegeben.
            </p>
            <pre>{JSON.stringify(report, null, 2)}</pre>
          </details>
        </section>
      </div>
      <div className="stack">
        <section>
          <h2>OpenBilanz verbinden</h2>
          {actor ? (
            <>
              <p>
                Server · {actor.name} · {actor.role}
              </p>
              <small>MCP-Endpunkt für deinen Client</small>
              <pre>{location.origin + '/mcp'}</pre>
              <div className="tools">
                <Copy text={location.origin + '/mcp'} />
                {actor.role === 'owner' && (
                  <Button onClick={team}>
                    Zugänge verwalten
                    <ArrowRight />
                  </Button>
                )}
              </div>
              <p>
                Für den Client einen eigenen MCP-Schlüssel oder den eingerichteten OAuth-Zugang für{' '}
                <b>{actor.tenant}</b> verwenden. Ein Firmenwechsel im Browser ändert die Zuordnung des
                MCP-Schlüssels nicht.
              </p>
            </>
          ) : (
            <>
              <p>
                Deine Browserdaten sind vom MCP-Server getrennt. Lege eine Firma auf dem Server an oder
                übernimm dort eine V3-Sicherung als Kopie.
              </p>
              <Button onClick={open}>Arbeitsbereich und Sicherungen</Button>
            </>
          )}
          <details>
            <summary>Lokaler Start über stdio</summary>
            <p>Im gebauten V3-Projekt die Datenbank und den Mandanten deiner Installation angeben.</p>
            <pre>
              {'OB_DB=/pfad/openbilanz.sqlite OB_TENANT=' +
                (actor?.tenant || 'meine-firma') +
                ' node dist/mcp/index.mjs'}
            </pre>
            <p>
              Für Entwürfe zusätzlich OB_MCP_WRITE=draft setzen. Für eigene Integrationen stehen REST
              unter /api und das Schema unter /openapi.json bereit.
            </p>
          </details>
        </section>
        <section>
          <div className="tools">
            <ShieldCheck />
            <h2>Berechtigungen</h2>
          </div>
          <h3>Lesen</h3>
          <p>
            26 Werkzeuge für Berichte, Journal und offene Aufgaben. Je nach Client können Geschäftsdaten
            an den KI-Anbieter gelangen.
          </p>
          <details>
            <summary>Weitere Abfragen ausprobieren</summary>
            {[
              'Zeig mir mit get_dashboard Auftragsbestand, Umsatzrendite und ungeklärte EÜR-Zahlungen.',
              'Zeig mir mit get_tasks meine offenen Aufgaben und prüfe mit list_recurring die fälligen Serien.',
              'Nutze ask_finance für die Frage „Wie entwickelt sich unsere Liquidität?“',
              'Welche Belege kann ich laut suggest_documents direkt zuordnen?',
              'Priorisiere mit check_closing für den ausgewählten Monat offene Schritte und zeige mögliche Doppelbuchungen.',
              'Welche Bankumsätze haben laut suggest_bank_matches einen Beleg mit passender Rechnungsnummer und einen Kontovorschlag?',
              'Zeige mit get_annual_review die nächsten Schritte für den Jahresabschluss.',
              'Prüfe mit suggest_bank_matches, welche Umsätze eindeutig passen und welche Konten sich aus früheren Buchungen ergeben.',
              'Welche Angebote sollte ich heute laut list_quotes nachfassen?',
              'Prüfe mit list_jobs, bei welchen Aufträgen noch Kosten fehlen und welche Leistungen noch abzurechnen sind.',
              'Zeige mit list_articles alle aktiven Artikel, Bestände, offenen Bestellmengen und Vorlagen. Prüfe die offenen Felder vor einem Rechnungsentwurf.',
              'Welche Serientermine sind laut list_invoice_series fällig?',
              'Zeige mit list_partner_balances die größten offenen Forderungen.',
              'Vergleiche mit list_scenarios die Planbestände und nenne Monate unter dem Mindestbestand.',
              'Zeige mir mit list_contacts die aktiven Lieferanten.',
              'Liste mit list_assets die geplanten und gebuchten Abschreibungen auf.',
            ].map((t) => (
              <div key={t} className="block">
                <p>{t}</p>
                <Copy text={t} />
              </div>
            ))}
          </details>
          <h3>Entwürfe</h3>
          <p>
            Vier weitere Werkzeuge für Buchungen, Rechnungen, Regeln und Bankimporte. Aktualisiere den
            Posteingang, um Vorschläge zu prüfen.
          </p>
          <p className="note">MCP kann weder freigeben noch stornieren oder Monate festschreiben.</p>
        </section>
      </div>
    </div>
  )
}
