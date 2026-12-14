import { check, type State } from '../core/schema.ts'
export type Location = NonNullable<State['stationery']>['address']
export type Route = { meters: number; minutes: number; from: string; to: string }
export type RequestRoute = (from: Location, to: Location) => Promise<Route>
export function postalEstimate(data: string, from: string, to: string, factor: number, speed: number) {
  check(/^\d{5}$/.test(from) && /^\d{5}$/.test(to), 'Zwei deutsche Postleitzahlen angeben.')
  check(from !== to, 'Gleiche Postleitzahl. Bitte die Strecke manuell eintragen.')
  check(
    factor >= 1 && factor <= 3 && speed >= 5 && speed <= 130,
    'Umwegfaktor von 1 bis 3 und Geschwindigkeit von 5 bis 130 km/h verwenden.'
  )
  function point(code: string) {
    const m = new RegExp('^' + code + '\\t(\\d+)\\t(\\d+)$', 'm').exec(data)
    check(m, 'Postleitzahl ' + code + ' nicht gefunden.')
    return [Number(m[1]), Number(m[2])].map((v) => ((v / 10000) * Math.PI) / 180)
  }
  const [a, b] = point(from),
    [c, d] = point(to)
  const h = Math.sin((a - c) / 2) ** 2 + Math.cos(a) * Math.cos(c) * Math.sin((b - d) / 2) ** 2
  const direct = 12742 * Math.asin(Math.sqrt(h))
  check(direct >= 0.1, 'PLZ-Gebiete liegen zu dicht beieinander. Strecke manuell eingeben.')
  const km = direct * factor
  return {
    direct: Math.round(direct * 10) / 10,
    meters: Math.round(km * 10) * 100,
    minutes: Math.max(1, Math.round((km / speed) * 60)),
  }
}
