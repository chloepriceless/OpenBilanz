import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const pkgs = JSON.parse(
  execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], { encoding: 'utf8' })
)
const content = [
  'OpenBilanz 3.0 · https://github.com/chloepriceless/OpenBilanz',
  readFileSync('../LICENSE', 'utf8'),
]
for (const dependencies of Object.values(pkgs)) {
  for (const { name, versions, license, homepage, paths } of dependencies) {
    content.push([name, ...versions, license, homepage].filter(Boolean).join(' · '))
    for (const dir of paths) {
      const file = readdirSync(dir).find((x) => /^licen[cs]e(?:\.(txt|md))?$/i.test(x))
      if (file) content.push(readFileSync(join(dir, file), 'utf8'))
    }
  }
}
writeFileSync('apps/web/dist/notices.txt', content.join('\n\n'))
