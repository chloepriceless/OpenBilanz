import { existsSync, readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { it, expect } from 'vitest'
import legacy from '../packages/fachlogik/index.cjs'
import { demo } from '../packages/core/demo.ts'
import { journalSource, statement } from '../packages/accounting/statements.ts'

// Offline check against the two optional, checksum-verified packages installed by
// tools/setup-taxonomie.sh. Browser tests separately validate the instances with Arelle.
for (const edition of ['6.9', '6.10'] as const) {
  const zip = new URL('../../taxonomie/taxonomy-' + edition + '.zip', import.meta.url)
  it.skipIf(!existsSync(zip))(
    'prüft alle Zuordnungen und XML-Elemente gegen die XSD ' + edition,
    () => {
      const t = legacy.taxonomy.forVersion(edition)
      const files = unzipSync(readFileSync(zip), {
        filter: ({ name }) =>
          ['de-gaap-ci', 'de-gcd'].some((ns) => name.endsWith('/' + ns + '-' + t.STAND + '.xsd')) ||
          name.endsWith('/de-gcd-' + t.STAND + '-reference-fiscal.xml'),
      })
      function declarations(ns: string) {
        const file = Object.keys(files).find((key) => key.endsWith('/' + ns + '-' + t.STAND + '.xsd'))
        expect(file).toBeDefined()
        const xsd = strFromU8(files[file!])
        const names = new Set<string>()
        for (const [element] of xsd.matchAll(/<xs:element\s[^>]*>/g)) {
          const name = element.match(/\bname="([^"]+)"/)?.[1]
          if (name && !element.includes('abstract="true"')) names.add(name)
        }
        return names
      }
      const gaap = declarations('de-gaap-ci')
      const gcd = declarations('de-gcd')
      const references = strFromU8(
        files[Object.keys(files).find((key) => key.endsWith('-reference-fiscal.xml'))!]
      )
      const fiscal = [
        ...references.matchAll(
          /<reference\s[^>]*\bid="reference_de-gcd_([^"]+)"[^>]*>([\s\S]*?)<\/reference>/g
        ),
      ]
      const prohibited = new Set(
        fiscal
          .filter(([, , properties]) =>
            properties.includes('<hgbref:notPermittedFor>Einreichung an Finanzverwaltung<')
          )
          .map(([, name]) => name)
      )
      expect(prohibited.has('genInfo.company.id.legalStatus.legalStatus.gGMBH')).toBe(true)
      const mandatory = fiscal
        .filter(
          ([, , properties]) =>
            properties.includes('<hgbref:legalFormKSt>true<') &&
            properties.includes('<hgbref:fiscalRequirement>Mussfeld<') &&
            !properties.includes('<hgbref:onlyPermittedForSoBil_ErgBil>true<')
        )
        .map(([, name]) => name)
      expect(mandatory.length).toBeGreaterThan(40)
      const mapped = new Set([
        ...Object.values(t.BILANZ),
        ...Object.values(t.KAPITAL),
        ...Object.values(t.GUV),
        ...Object.values(t.GUV_SUMMEN)
          .flat()
          .map((x) => x.el),
      ])
      expect([...mapped].filter((name) => !gaap.has(name))).toEqual([])
      const { werte, kapital, ...annual } = journalSource(demo(2026)).closing
      for (const [guvVerfahren, rechtsform] of [
        ['GKV', 'GmbH'],
        ['UKV', 'UG'],
        ['KLEINST', 'gGmbH'],
      ]) {
        const xml = statement(
          {
            name: 'Test',
            rechtsform,
            steuernummer: '5133081508159',
            strasse: 'Testweg',
            ort: 'Musterstadt',
            plz: '12345',
          },
          { ...annual, guvVerfahren },
          edition
        ).validationXml()
        for (const [, ns, name] of xml.matchAll(/<(de-gaap-ci|de-gcd):([^ >]+)/g)) {
          expect((ns === 'de-gcd' ? gcd : gaap).has(name), name).toBe(true)
        }
        const reported = new Set([...xml.matchAll(/<de-gcd:([^\s/>]+)/g)].map(([, name]) => name))
        expect(mandatory.filter((name) => !reported.has(name))).toEqual([])
        expect([...reported].filter((name) => prohibited.has(name))).toEqual([])
      }
    }
  )
}
