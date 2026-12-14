import { Button, day } from '../../packages/ui/index.tsx'
import type { Shift, Timer } from '../../packages/invoices/jobs.ts'
import {
  breakMinutes,
  duration,
  validateShift,
  shiftHours,
  type Break,
} from '../../packages/invoices/worktime.ts'
import { numberText } from './articles.tsx'
import { errorText } from './letters.tsx'

export type DayInput = { pause: string; breaks?: Break[]; billed: string; change: number }
export function dayInput(shift?: Shift | Timer): DayInput {
  return {
    pause: String(shift?.pause ?? 0),
    breaks: shift?.breaks?.length ? shift.breaks : undefined,
    billed: shift && 'billedMinutes' in shift ? String(shift.billedMinutes ?? '') : '',
    change: shift && 'clockChange' in shift ? (shift.clockChange ?? 0) : 0,
  }
}
export function readShift(input: DayInput, from: string, to: string, internal: boolean): Shift {
  const pause = input.breaks ? breakMinutes(from, to, input.breaks) : Number(input.pause)
  const shift: Shift = {
    from,
    to,
    pause,
    worker: '',
    breaks: input.breaks,
    billedMinutes: internal || !input.billed ? undefined : Number(input.billed),
    clockChange: input.change === 60 ? 60 : input.change === -60 ? -60 : undefined,
  }
  validateShift(shift)
  return shift
}
export function ShiftFields({
  date,
  from,
  to,
  input,
  update,
  internal,
  split,
}: {
  date: string
  from: string
  to: string
  input: DayInput
  update: (val: DayInput) => void
  internal: boolean
  split: boolean
}) {
  const intervals = input.breaks
  const patch = (part: Partial<DayInput>) => update({ ...input, ...part })
  function edit(i: number, part: Partial<Break>) {
    patch({ breaks: intervals!.map((b, n) => (i === n ? { ...b, ...part } : b)) })
  }
  let shift: Shift | undefined,
    problem = ''
  if (from && to) {
    try {
      shift = readShift(input, from, to, internal)
    } catch (e) {
      problem = errorText(e)
    }
  }
  const minutes = shift ? duration(shift) : 0
  const clockDay = new Date(date + 'T00:00')
  const change = clockDay.getTimezoneOffset() - new Date(date + 'T23:59').getTimezoneOffset()
  return (
    <div className="shift-day">
      {split && (
        <b>
          {day(date)} · {from}–{to}
        </b>
      )}
      <label>
        Pause (Minuten)
        <input
          type="number"
          min={0}
          required
          max={1439}
          readOnly={!!intervals}
          value={intervals ? (shift?.pause ?? '') : input.pause}
          onChange={(e) => patch({ pause: e.target.value })}
        />
      </label>
      {intervals?.map((b, i) => (
        <div className="shift-break" key={i}>
          <label>
            Pause {i + 1} von
            <input
              type="time"
              required
              value={b.from}
              onChange={(e) => edit(i, { from: e.target.value })}
            />
          </label>
          <label>
            Pause {i + 1} bis
            <input
              type="time"
              required
              disabled={b.to === '24:00'}
              value={b.to === '24:00' ? '' : b.to}
              onChange={(e) => edit(i, { to: e.target.value })}
            />
          </label>
          <Button
            aria-label={'Pause ' + (i + 1) + ' entfernen'}
            onClick={() =>
              patch(
                intervals.length === 1
                  ? { breaks: undefined, pause: '0' }
                  : { breaks: intervals.filter((_, n) => n !== i) }
              )
            }
          >
            ×
          </Button>
          {to === '24:00' && (
            <label className="check">
              <input
                type="checkbox"
                checked={b.to === '24:00'}
                onChange={(e) => edit(i, { to: e.target.checked ? '24:00' : '' })}
              />
              Pause bis Mitternacht
            </label>
          )}
        </div>
      ))}
      <div className="tools">
        <Button
          disabled={(intervals?.length ?? 0) >= 100}
          onClick={() => patch({ breaks: [...(intervals ?? []), { from: '', to: '' }] })}
        >
          {intervals
            ? 'Weitere Pause'
            : Number(input.pause)
              ? 'Minuten durch Pausenzeiten ersetzen'
              : 'Pausenzeiten eintragen'}
        </Button>
        {intervals && (
          <Button
            onClick={() => patch({ breaks: undefined, pause: String(shift?.pause ?? input.pause) })}
          >
            Nur Gesamtdauer
          </Button>
        )}
      </div>
      {(!!change || !!input.change) && (
        <label>
          Zeitumstellung
          <select value={input.change} onChange={(e) => patch({ change: Number(e.target.value) })}>
            <option value={0}>Keine Korrektur</option>
            <option value={-60}>Sommerzeit · 1 Stunde abziehen</option>
            <option value={60}>Winterzeit · 1 Stunde ergänzen</option>
          </select>
          <small>
            Nur anpassen, wenn der Einsatz die Umstellung umfasst. Bei einer Pause über die Umstellung
            die tatsächliche Pausendauer in Minuten angeben.
          </small>
        </label>
      )}
      {problem && <small role="alert">{problem}</small>}
      {!internal && (
        <details open={input.billed ? true : undefined}>
          <summary>
            Abweichende Rechnungszeit{input.billed ? ' · ' + input.billed + ' Min.' : ''}
          </summary>
          <label>
            Berechnete Minuten
            <input
              type="number"
              min="1"
              max="1500"
              placeholder={String(minutes)}
              value={input.billed}
              onChange={(e) => patch({ billed: e.target.value })}
            />
          </label>
          <small>
            Leer lassen für die tatsächliche Dauer. Abweichende Zeiten nur nach Vereinbarung, etwa bei
            Kulanz oder Mindestdauer. Kosten und Stundennachweis bleiben minutengenau.
          </small>
        </details>
      )}
      {shift && (
        <div className="note">
          <b>
            {Math.floor(minutes / 60)} Std. {minutes % 60} Min. Arbeit
          </b>
          <small>
            {internal
              ? 'Nur intern'
              : 'Rechnungsmenge ' + numberText(shiftHours(shift)) + ' Std. pro Person'}
          </small>
        </div>
      )}
    </div>
  )
}
