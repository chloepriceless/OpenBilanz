import { ArrowLeft, ArrowRight, Check, LockKeyhole } from 'lucide-react'
import { Button, Jump, money } from '../../packages/ui/index.tsx'
import type { monthStatus } from '../../packages/accounting/closing.ts'
type Status = ReturnType<typeof monthStatus>
export function steps(m: Status) {
  return [
    {
      label: 'Entwürfe',
      title: 'Vorschläge prüfen',
      count: m.drafts,
      target: 'Posteingang',
      action: 'Entwürfe prüfen',
      detail: 'Prüfe Buchungen und Bankimporte. Ein Import kann mehrere Monate betreffen.',
    },
    {
      label: 'Bank',
      title: 'Bankumsätze abgleichen',
      count: m.unmatched,
      target: 'Bank',
      action: 'Zum Bankabgleich',
      detail:
        'Ordne Bankumsätze den Buchungen zu. Prüfe neue Buchungsvorschläge anschließend im Posteingang.',
    },
    {
      label: 'Belege',
      title: 'Nachweise ergänzen',
      count: m.missing,
      target: 'Fehlende Belege',
      action: 'Fehlende Belege anzeigen',
      detail:
        'Ergänze Belege über die Buchungsdetails. Fehlende Nachweise sind ein Hinweis und verhindern die Festschreibung nicht.',
      optional: true,
    },
    {
      label: 'Journal',
      title: 'Monatsjournal prüfen',
      count: m.invalid,
      target: 'Journal',
      action: 'Monatsjournal öffnen',
      detail:
        'Prüfe Datum, Konten und Buchungsvolumen. Gleiche die Buchungen mit deinen Unterlagen ab.',
    },
  ]
}
export function MonthGuide({
  info,
  step,
  move,
  go,
  finish,
}: {
  info: Status
  step: number
  move: (step: number) => void
  go: (page: string, month: number) => void
  finish: boolean
}) {
  const checks = steps(info)
  const current = checks[step]
  const blocked = checks.findIndex((c) => c.count > 0 && !c.optional)
  return (
    <section className="guide">
      <div className="row">
        <h2>
          Schritt {step + 1} von 5 · {info.period}
        </h2>
        <Button onClick={() => move(-1)}>Anleitung beenden</Button>
      </div>
      <div className="guide-track" role="group" aria-label="Schritte zum Monatsabschluss">
        {[...checks, { label: 'Abschluss', count: 0 }].map((c, i) => (
          <button key={c.label} aria-current={step === i ? 'step' : undefined} onClick={() => move(i)}>
            <span>{i === 4 ? <LockKeyhole /> : c.count ? c.count : <Check />}</span>
            {c.label}
          </button>
        ))}
      </div>
      {current ? (
        <div aria-live="polite">
          <div className="row">
            <h3>{current.title}</h3>
            <span className={current.count ? 'badge' : 'pill'}>
              {current.count
                ? current.count + (current.optional ? ' Hinweise' : ' offen')
                : 'Keine offenen Punkte'}
            </span>
          </div>
          <p>{current.detail}</p>
          {step === 3 && (
            <p>
              <b>
                {info.entries} Buchungen · {money(info.turnover)}
              </b>
            </p>
          )}
          <Jump text={current.action} onClick={() => go(current.target, info.month)} />
        </div>
      ) : (
        <div aria-live="polite">
          <h3>
            {info.hash
              ? 'Monat festgeschrieben'
              : blocked >= 0
                ? 'Offene Punkte klären'
                : !info.entries
                  ? 'Noch keine Buchungen'
                  : 'Abschluss prüfen'}
          </h3>
          <p>
            {info.entries} Buchungen · {money(info.turnover)} · {info.missing} ohne Beleg
          </p>
          {blocked >= 0 ? (
            <Jump text={'Zurück zu ' + checks[blocked].label} onClick={() => move(blocked)} />
          ) : info.hash ? (
            <Jump text="Kanzleipaket vorbereiten" onClick={() => go('Kanzlei', info.month)} />
          ) : (
            <p>
              {finish
                ? 'Prüfe die Zusammenfassung unten. Die endgültige Festschreibung erfordert deine Bestätigung.'
                : 'Die endgültige Festschreibung erfordert die Inhaberrolle.'}
            </p>
          )}
        </div>
      )}
      <div className="row guide-nav">
        <Button disabled={!step} onClick={() => move(step - 1)}>
          <ArrowLeft />
          Zurück
        </Button>
        {current && (
          <Button className="primary" onClick={() => move(step + 1)}>
            {current.count && !current.optional
              ? 'Später klären'
              : step === 3
                ? 'Zur Zusammenfassung'
                : 'Weiter'}
            <ArrowRight />
          </Button>
        )}
      </div>
    </section>
  )
}
