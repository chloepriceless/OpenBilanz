import { spawnSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const python = process.platform === 'win32' ? 'python' : 'python3'
const available = spawnSync(python, ['--version'], { timeout: 5000 }).status === 0

it.skipIf(!available)(
  'prüft beide ERiC-Fallserien und die Auswertung ohne Originalbibliothek',
  ({ onTestFinished }) => {
    const cases = spawnSync(process.execPath, ['--import', 'tsx', 'tests/eric-cases.ts'], {
      maxBuffer: 4_000_000,
      timeout: 15000,
    })
    expect(cases.status, cases.stderr?.toString()).toBe(0)
    // Keep an explicit end of input even under load. A synchronous pipe can
    // stall with the complete multi-megabyte fixture on macOS.
    const dir = mkdtempSync(join(tmpdir(), 'openbilanz-fixture-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    const path = join(dir, 'faelle.json')
    const run = (input: Buffer | string) => {
      writeFileSync(path, input, { mode: 0o600 })
      const source = openSync(path, 'r')
      try {
        return spawnSync(python, ['-B', 'scripts/eric-check.py', 'prepare', '--stdin'], {
          stdio: [source, 'pipe', 'pipe'],
          encoding: 'utf8',
          timeout: 10000,
        })
      } finally {
        closeSync(source)
      }
    }
    const valid = run(cases.stdout)
    expect(valid.status, valid.stderr).toBe(0)
    expect(valid.stdout.match(/16 Testfälle vorbereitet. Kein ERiC-Lauf/g)).toHaveLength(2)
    const data = JSON.parse(cases.stdout.toString())
    const group = data['6.9']
    const first: string = group.Jahresabschluss
    for (const xml of [
      first.replace('Musterstadt', 'Ort geändert'),
      first.replace('5133081508159', '0000000000000'),
      first.replace('version="000002"', 'version="8"'),
      first.replace('<EBilanz ', '<!DOCTYPE EBilanz><EBilanz '),
      data['6.10'].Jahresabschluss,
    ]) {
      group.Jahresabschluss = xml
      expect(run(JSON.stringify(data)).status).toBe(1)
    }
    delete group.Jahresabschluss
    expect(run(JSON.stringify(data)).status).toBe(1)
    // Exercise the fixed flags and strict result contract without a real ID, SDK or network.
    const check = spawnSync(
      python,
      [
        '-B',
        '-c',
        `
import os, runpy, tempfile
from pathlib import Path
import xml.etree.ElementTree as ET
m = runpy.run_path("scripts/eric-check.py")
assert m["FLAGS"] == 130
with tempfile.TemporaryDirectory() as d:
    p = Path(d)/"id"
    os.environ["OB_ERIC_ID_FILE"] = str(p)
    for invalid in ["", "74931", "00000", "1a345", "123456", "<xml/>"]:
        p.write_text(invalid)
        try:
            m["manufacturer"]()
        except ValueError:
            continue
        raise AssertionError("Ungültige ID akzeptiert")
ticket = "6915"
out = ET.fromstring(m["envelope"]("<EBilanz/>", "3.0.0", "", ticket))
assert out.findtext(".//{*}Testmerker") == "700000004"
assert out.findtext(".//{*}Empfaenger") == m["NUMBER"][:4]
assert out.findtext(".//{*}NutzdatenTicket") == ticket
assert len(out.findall(".//{*}Nutzdatenblock")) == 1
def test(rc, tag, expect=None):
    raw = '<EricBearbeiteVorgang xmlns="http://www.elster.de/EricXML/1.1/EricBearbeiteVorgang">' + tag + '</EricBearbeiteVorgang>'
    return m["verdict"](rc, raw, expect, ticket)[0]
assert test(0, "<Erfolg/>")
assert not test(0, "<Erfolg><Hinweis/></Erfolg>")
assert not test(0, "<Erfolg/><Transfers/>")
assert not test(610001003, "<Hinweis/>")
assert not m["verdict"](0, b"", None, ticket)[0]
ref = "<Nutzdatenticket>" + ticket + "</Nutzdatenticket>"
err = "<FehlerRegelpruefung>" + ref + "<FachlicheFehlerId>170205051</FachlicheFehlerId></FehlerRegelpruefung>"
assert test(610001002, err, "170205051")
assert not test(610001002, err.replace(ticket, "6916"), "170205051")
assert not test(610001002, err.replace(ref, ""), "170205051")
assert not test(610001002, err.replace(ref, ref + ref), "170205051")
assert not test(610001002, err.replace(ref, ref + "<FachlicheHinweisId/>"), "170205051")
assert not test(610001002, err + err.replace("170205051", "170205022"), "170205051")
assert not test(610001002, err + "<FehlerRegelpruefung/>", "170205051")
assert not test(610001002, err.replace("FachlicheFehlerId", "FachlicheHinweisId"), "170205051")
assert not test(610001002, err + "<Hinweis/>", "170205051")
assert not test(610001002, err, "170205022")
assert not test(610001002, err)
assert not test(0, "<Erfolg/>", "170205051")
`,
      ],
      { encoding: 'utf8', timeout: 10000 }
    )
    expect(check.status, check.stderr).toBe(0)
  },
  30_000
)
