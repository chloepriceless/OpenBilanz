import { z } from 'zod'
import { address, key, check } from '../../packages/core/schema.ts'
import type { Location, Route } from '../../packages/invoices/distance.ts'
export const routeRequest = z.strictObject({
  tenant: key,
  confirm: z.literal(true),
  from: address,
  to: address,
})
const point = z.object({ lat: z.number().min(47).max(55.2), lng: z.number().min(5.7).max(15.2) })
const result = z.object({
  hits: z.array(
    z.object({
      countrycode: z.string().optional(),
      postcode: z.string().optional(),
      point: z.unknown(),
      city: z.string().optional(),
      street: z.string().optional(),
      name: z.string().optional(),
      housenumber: z.string().optional(),
    })
  ),
})
const summary = z.object({
  paths: z
    .array(
      z.object({
        distance: z.number().positive().max(10000000),
        time: z.number().positive().max(86400000),
      })
    )
    .min(1),
})
export async function drivingRoute(token: string, from: Location, to: Location): Promise<Route> {
  check(
    [from, to].every((a) => /^\d{5}$/.test(a.zip)),
    'Deutsche PLZ erforderlich.'
  )
  const signal = AbortSignal.timeout(12000)
  async function get(service: 'geocode' | 'route', params: URLSearchParams) {
    params.set('locale', 'de')
    params.set('key', token)
    const response = await fetch('https://graphhopper.com/api/1/' + service + '?' + params, {
      signal,
      redirect: 'error',
      cache: 'no-store',
    })
    check(response.ok, 'Routendienst nicht erreichbar.')
    return response.json()
  }
  async function locate(a: Location) {
    const data = result.parse(
      await get(
        'geocode',
        new URLSearchParams({ q: a.street + ', ' + a.zip + ' ' + a.city + ', Deutschland', limit: '5' })
      )
    )
    const hits = data.hits.filter(
      (h) => h.countrycode?.toUpperCase() === 'DE' && h.postcode === a.zip && (h.street || h.name)
    )
    check(hits.length === 1, 'Adresse nicht eindeutig.')
    const h = hits[0],
      p = point.parse(h.point)
    return {
      point: p.lat + ',' + p.lng,
      label: [h.street ?? h.name, h.housenumber, h.postcode, h.city].filter(Boolean).join(' '),
    }
  }
  const [start, end] = await Promise.all([locate(from), locate(to)])
  check(start.point !== end.point, 'Ziel und Start sind gleich.')
  const params = new URLSearchParams({ profile: 'car', calc_points: 'false', instructions: 'false' })
  params.append('point', start.point)
  params.append('point', end.point)
  const path = summary.parse(await get('route', params)).paths[0]
  return {
    meters: Math.max(1, Math.round(path.distance)),
    minutes: Math.max(1, Math.round(path.time / 60000)),
    from: start.label,
    to: end.label,
  }
}
