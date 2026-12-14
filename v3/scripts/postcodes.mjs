// Download https://download.geonames.org/export/zip/DE.zip and run from v3:
// node scripts/postcodes.mjs /path/to/DE.zip
import { readFileSync, writeFileSync } from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
const file = unzipSync(readFileSync(process.argv[2]))['DE.txt']
const zones = new Map()
for (const line of strFromU8(file).split('\n')) {
  const fields = line.split('\t')
  const code = fields[1],
    lat = Number(fields[9]),
    lon = Number(fields[10])
  if (
    fields[0] !== 'DE' ||
    !/^\d{5}$/.test(code) ||
    !(lat >= 47 && lat <= 55.2 && lon >= 5.7 && lon <= 15.2)
  )
    continue
  const z = zones.get(code) ?? { lat: 0, lon: 0, count: 0 }
  z.lat += lat
  z.lon += lon
  z.count++
  zones.set(code, z)
}
if (zones.size < 8000) throw Error('Incomplete postal data')
const rows = [...zones]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([code, z]) =>
    [code, Math.round((z.lat * 10000) / z.count), Math.round((z.lon * 10000) / z.count)].join('\t')
  )
writeFileSync('packages/invoices/de-postcodes.tsv', rows.join('\n') + '\n')
