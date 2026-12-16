import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { check } from '../core/schema.ts'
import type { VatReturn } from './ustva.ts'

const ink = rgb(0.08, 0.17, 0.24),
  gray = rgb(0.28, 0.36, 0.43),
  pale = rgb(0.94, 0.96, 0.97)
const amount = (c: number) =>
  new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100)
const day = (d: string) => d.split('-').reverse().join('.')

// Zusammenfassung zum Ablegen und Abtippen. Keine amtliche Anmeldung und kein Versand.
export async function vatPDF(company: string, r: VatReturn, fonts?: Uint8Array[]) {
  check(!r.blocked.length, 'Voranmeldung gesperrt. ' + (r.blocked[0] ?? ''))
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const files = fonts ?? (await (await import('../invoices/pdf.ts')).loadFonts())
  const [normal, bold] = await Promise.all(files.map((f) => doc.embedFont(f, { subset: true })))
  doc.setTitle('Umsatzsteuer-Voranmeldung ' + r.period.label)
  doc.setAuthor(company)
  doc.setCreator('OpenBilanz')
  const supported = new Set(normal.getCharacterSet())
  const clean = (t: string) =>
    [...t.replace(/\s+/gu, ' ')].map((c) => (supported.has(c.codePointAt(0)!) ? c : '?')).join('')
  let p!: PDFPage,
    y = 0
  function draw(t: string, x: number, size = 10, font: PDFFont = normal, color = ink, right = false) {
    const value = clean(t)
    p.drawText(value, { x: right ? x - font.widthOfTextAtSize(value, size) : x, y, font, size, color })
  }
  function page() {
    p = doc.addPage([595, 842])
    y = 790
  }
  function room(h: number) {
    if (y - h < 60) page()
  }
  function wrap(t: string, width: number, size = 9) {
    const out: string[] = []
    let line = ''
    for (const word of clean(t).split(' ')) {
      const next = line ? line + ' ' + word : word
      if (normal.widthOfTextAtSize(next, size) > width && line) {
        out.push(line)
        line = word
      } else line = next
    }
    if (line) out.push(line)
    return out
  }
  page()
  draw('Umsatzsteuer-Voranmeldung', 44, 20, bold)
  y -= 24
  draw(
    company + ' · ' + r.period.label + ' (' + day(r.period.from) + ' – ' + day(r.period.to) + ')',
    44,
    11
  )
  y -= 16
  draw(
    'Aufbereitung aus der Buchhaltung. Übermittlung nur über ELSTER, nicht durch OpenBilanz.',
    44,
    9,
    normal,
    gray
  )
  y -= 26
  p.drawRectangle({ x: 40, y: y - 8, width: 515, height: 24, color: pale })
  draw('Zeile', 44, 9, bold)
  draw('Bezeichnung', 80, 9, bold)
  draw('Bemessungsgrundlage', 420, 9, bold, ink, true)
  draw('Steuer', 551, 9, bold, ink, true)
  y -= 26
  for (const l of r.lines) {
    const shown = l.sum || l.line === 50 || l.base?.cents || l.tax?.cents
    if (!shown) continue
    const label = wrap(l.label, 250)
    room(14 * label.length + 6)
    draw(String(l.line), 44, 9, l.sum ? bold : normal)
    label.forEach((t, i) => {
      if (i) y -= 12
      draw(t, 80, 9, l.sum ? bold : normal)
    })
    if (l.base) draw('Kz ' + l.base.kz + '   ' + amount(l.base.cents), 420, 9, normal, ink, true)
    if (l.tax)
      draw(
        (l.tax.kz ? 'Kz ' + l.tax.kz + '   ' : '') + amount(l.tax.cents),
        551,
        9,
        l.sum ? bold : normal,
        ink,
        true
      )
    y -= 16
  }
  y -= 8
  const notes = [
    ...(r.deadline
      ? ['Abgabe und Zahlung bis ' + day(r.deadline.date) + ' (' + r.deadline.paragraph + ').']
      : []),
    'ELSTER: Bemessungsgrundlagen in vollen Euro, Steuerbeträge mit Cent. Die Steuer zu Kz 81, 86, 89 und 93 berechnet ELSTER aus der Bemessungsgrundlage; der Wert in Kz 83 kann deshalb um Cent abweichen.',
    ...r.warnings,
    ...r.notes,
  ]
  for (const t of notes) {
    const lines = wrap(t, 505, 8)
    room(lines.length * 11 + 4)
    for (const line of lines) {
      draw(line, 44, 8, normal, gray)
      y -= 11
    }
    y -= 4
  }
  return doc.save()
}
