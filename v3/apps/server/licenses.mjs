import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const pkgs = JSON.parse(
  execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], { encoding: 'utf8' })
)
const content = [
  'German postcode centroids · GeoNames https://www.geonames.org/ · https://download.geonames.org/export/zip/DE.zip · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ · averaged and rounded per postal code by OpenBilanz',
  'OpenBilanz ' +
    JSON.parse(readFileSync('package.json', 'utf8')).version +
    ' · https://github.com/chloepriceless/OpenBilanz',
  readFileSync('../LICENSE', 'utf8'),
]
for (const dependencies of Object.values(pkgs)) {
  for (const { name, versions, license, homepage, paths } of dependencies) {
    content.push([name, ...versions, license, homepage].filter(Boolean).join(' · '))
    for (const dir of paths) {
      const file =
        name === 'ibantools'
          ? 'LICENSE.MIT'
          : readdirSync(dir).find((x) => /^licen[cs]e(?:\.(txt|md))?$/i.test(x))
      if (file) content.push(readFileSync(join(dir, file), 'utf8'))
    }
  }
}
writeFileSync('apps/web/dist/notices.txt', content.join('\n\n'))
