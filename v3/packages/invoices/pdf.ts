import qrcode from 'qrcode-generator'
import { giroText } from './giro.ts'
import { seriesNames, type Paper } from './sales.ts'
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { linesFor, type Letter } from './issue.ts'
import {
  type Invoice,
  totals,
  travelNet,
  laborSummary,
  linePrice,
  lineNet,
  lineLabel,
  lineUnit,
} from './ledger.ts'
import { check } from '../core/schema.ts'
import { categories, categoryOf, reasonOf, smallText } from './tax.ts'

// Foreign recipients get the country in capitals below the city (DIN 5008).
const countryName = (code: string) => {
  try {
    return (new Intl.DisplayNames(['de'], { type: 'region' }).of(code) ?? code).toUpperCase()
  } catch {
    return code
  }
}
const day = (d: string) => d.split('-').reverse().join('.')
const money = (n: number) =>
  new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    n / 100
  ) + ' €'
const ink = rgb(0.08, 0.17, 0.24),
  gray = rgb(0.28, 0.36, 0.43),
  line = rgb(0.86, 0.9, 0.92),
  pale = rgb(0.94, 0.96, 0.97)
async function load(path: string) {
  const response = await fetch('./fonts/' + path + '.ttf')
  check(response.ok, 'Schrift nicht verfügbar')
  return new Uint8Array(await response.arrayBuffer())
}
export const loadFonts = () => Promise.all([load('regular'), load('bold')])
export function quotePDF(
  q: import('./quotes.ts').Quote,
  s: import('../core/schema.ts').State,
  fonts?: Uint8Array[]
) {
  const stationery = q.paper
  check(stationery, 'Bitte zuerst das Briefpapier einrichten.')
  const i: Invoice = {
    id: q.id,
    customer: q.customer,
    description: q.description,
    direction: 'out',
    lines: q.lines,
    cents: totals(q.lines)!.gross,
    due: q.validUntil,
  }
  return makePDF(
    i,
    {
      small: q.small,
      invoice: q.id,
      date: q.date,
      number: q.number,
      address: q.address,
      recipient: q.customer,
      company: s.company,
      stationery,
      service: q.date,
    },
    fonts,
    true
  )
}
export function jobPDF(p: Paper, fonts?: Uint8Array[]) {
  const delivery = p.kind === 'delivery'
  // Delivery slips deliberately omit monetary columns and discount labels.
  const lines = delivery ? p.lines.map((l) => ({ ...l, discount: undefined })) : p.lines
  return makePDF(
    {
      id: p.id,
      customer: p.customer,
      description: p.subject,
      direction: 'out',
      lines,
      cents: totals(lines)?.gross ?? 0,
      due: p.date,
    },
    {
      invoice: p.id,
      date: p.date,
      service: p.date,
      company: p.company,
      recipient: p.customer,
      address: p.address,
      small: p.small,
      stationery: p.paper,
      number: p.number,
    },
    fonts,
    false,
    p
  )
}
export function cancelPDF(i: Invoice, l: Letter, fonts?: Uint8Array[]) {
  check(i.cancelled, 'Rechnung ist nicht storniert.')
  return makePDF(i, l, fonts, false, undefined, i.cancelled)
}
export async function makePDF(
  i: Invoice,
  l: Letter,
  fonts?: Uint8Array[],
  quote = false,
  issued?: Paper,
  cancel?: Invoice['cancelled']
) {
  const titleText = cancel
    ? 'Stornorechnung'
    : issued
      ? seriesNames[issued.kind]
      : quote
        ? 'Angebot'
        : 'Rechnung'
  // A Stornorechnung repeats the original lines with negative amounts under its own number.
  const amount = (n: number) => money(cancel ? -n : n)
  const number = cancel?.number ?? l.number
  const delivery = issued?.kind === 'delivery'
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const [normal, bold] = await Promise.all(
    (fonts ?? (await loadFonts())).map((data) => doc.embedFont(data, { subset: true }))
  )
  const chars = new Set(normal.getCharacterSet())
  const paper = l.stationery
  doc.setTitle(titleText + ' ' + number)
  doc.setAuthor(l.company)
  doc.setCreator('OpenBilanz')
  const accent = rgb(
    ...([1, 3, 5].map((k) => parseInt(paper.accent.slice(k, k + 2), 16) / 255) as [
      number,
      number,
      number,
    ])
  )
  const logo = paper.logo ? await doc.embedPng(paper.logo) : undefined
  let p: PDFPage,
    y = 0
  function text(
    value: string,
    x: number,
    top: number,
    size = 10,
    font = normal,
    color = ink,
    right = false
  ) {
    const clean = value.replace(/\s+/gu, ' ').trim()
    check(
      [...clean].every((c) => chars.has(c.codePointAt(0)!)),
      'Nicht unterstütztes Schriftzeichen im Rechnungstext'
    )
    p.drawText(clean, {
      x: right ? x - font.widthOfTextAtSize(clean, size) : x,
      y: 842 - top,
      size,
      font,
      color,
    })
  }
  function wrap(value: string, width: number, size = 10, font: PDFFont = normal) {
    const lines: string[] = []
    let part = ''
    for (const word of value.trim().split(/\s+/)) {
      const trial = part ? part + ' ' + word : word
      if (font.widthOfTextAtSize(trial, size) <= width) {
        part = trial
        continue
      }
      if (part) lines.push(part)
      part = ''
      for (const ch of word) {
        if (font.widthOfTextAtSize(part + ch, size) > width) {
          lines.push(part)
          part = ''
        }
        part += ch
      }
    }
    if (part) lines.push(part)
    return lines
  }
  function bar(top: number, height: number, color = line, x = 44, width = 507) {
    p.drawRectangle({ x, y: 842 - top - height, width, height, color })
  }
  const contact = [
    paper.address.street,
    paper.address.zip + ' ' + paper.address.city,
    paper.phone,
    paper.email,
  ]
    .filter(Boolean)
    .join('  ·  ')
  const legal = [
    ...wrap('Steuernummer ' + paper.tax + (paper.vatId ? '  ·  USt-IdNr. ' + paper.vatId : ''), 448, 8),
    ...wrap(paper.footer, 448, 8),
  ]
  const end = 765 - legal.length * 11
  function page(first = false) {
    p = doc.addPage([595, 842])
    bar(0, 6, accent, 0, 595)
    const title = wrap(l.company, logo ? 365 : 507, 18, bold)
    check(title.length <= 3, 'Firmenname zu lang für das Briefpapier')
    title.forEach((v, k) => text(v, 44, 55 + k * 21, 18, bold))
    if (logo) {
      const dims = logo.scaleToFit(115, 45)
      p.drawImage(logo, { x: 551 - dims.width, y: 842 - 30 - dims.height, ...dims })
    }
    y = 68 + 21 * (title.length - 1)
    const address = wrap(contact, logo ? 368 : 507, 8.5)
    for (const v of address) {
      y += 12
      text(v, 44, y, 8.5, normal, gray)
    }
    y += 28
    bar(y, 1)
    y += 26
    if (first) {
      text(titleText.toUpperCase() + ' AN', 44, y, 8, bold, gray)
      text(titleText.toUpperCase(), 354, y, 8, bold, gray)
      let left = y + 20,
        right = y + 20
      for (const value of wrap(l.recipient, 277, 12, bold)) {
        text(value, 44, left, 12, bold)
        left += 15
      }
      for (const value of [
        l.address.street,
        l.address.zip + ' ' + l.address.city,
        ...(l.address.country && l.address.country !== 'DE' ? [countryName(l.address.country)] : []),
        ...(l.buyerVat ? ['USt-IdNr. ' + l.buyerVat] : []),
      ])
        for (const v of wrap(value, 277)) {
          text(v, 44, left)
          left += 14
        }
      for (const num of wrap(number, 197, 13, bold)) {
        text(num, 354, right, 13, bold)
        right += 16
      }
      right += 6
      for (const [name, value] of cancel
        ? [
            ['Stornodatum', cancel.date],
            ['Rechnung vom', l.date],
            ['Leistungsdatum', l.service],
          ]
        : issued
          ? [[delivery ? 'Lieferdatum' : 'Bestätigt am', issued.date]]
          : quote
            ? [
                ['Angebotsdatum', l.date],
                ['Gültig bis', i.due],
              ]
            : [
                ['Rechnungsdatum', l.date],
                ['Leistungsdatum', l.service],
                ['Fällig am', i.due],
              ]) {
        text(name, 354, right, 9, normal, gray)
        text(day(value), 551, right, 9, bold, ink, true)
        right += 15
      }
      y = Math.max(left, right) + 28
      if (i.lines)
        for (const v of wrap(i.description, 507, 12, bold)) {
          text(v, 44, y, 12, bold)
          y += 16
        }
      y += 14
      check(y < end - 55, 'Anschrift oder Beschreibung zu lang für den Rechnungskopf')
    } else {
      const ref = wrap(titleText + ' ' + number, 500, 11, bold)
      for (const v of ref) {
        text(v, 44, y, 11, bold)
        y += 14
      }
      y += 12
    }
  }
  function header() {
    bar(y, 26, pale)
    text(delivery ? 'ARTIKEL' : 'LEISTUNG', 52, y + 17, 8, bold)
    if (delivery) {
      text('MENGE', 543, y + 17, 8, bold, ink, true)
      y += 26
      return
    }
    for (const [label, x] of [
      ['MENGE', 309],
      ['EINZELPREIS', 400],
      [l.small ? '' : 'UST', 445],
      [l.small ? 'BETRAG' : 'NETTO', 543],
    ] as const)
      text(label, x, y + 17, 8, bold, ink, true)
    y += 26
  }
  page(true)
  header()
  const lines = linesFor(i, l.rate, l)
  const summary = totals(lines)
  check(
    i.direction === 'out' && l.invoice === i.id && (delivery || summary?.gross === i.cents),
    'Rechnungsdaten prüfen'
  )
  // VAT breakdown per category and rate, as on the electronic invoice.
  const rates = new Map<string, number>()
  for (const row of lines) {
    const caption = lineLabel(row) + (row.measure ? ' · ' + lineUnit(row) : '')
    const desc = wrap(caption, delivery ? 385 : 201, 9.5)
    const height = desc.length * 13 + 18
    if (y + height > end) {
      page()
      header()
    }
    const net = lineNet(row)
    const group = categoryOf(row) + ' ' + row.rate
    rates.set(group, (rates.get(group) ?? 0) + net)
    desc.forEach((v, k) => text(v, 52, y + 19 + k * 13, 9.5))
    if (delivery) text(String(row.quantity).replace('.', ','), 543, y + 19, 10, bold, ink, true)
    else
      for (const [value, x] of [
        [(cancel ? '−' : '') + String(row.quantity).replace('.', ','), 309],
        [linePrice(row), 400],
        [l.small ? '' : categories[categoryOf(row)].short || row.rate + ' %', 445],
        [amount(net), 543],
      ] as const)
        text(value, x, y + 19, 9, normal, ink, true)
    y += height
    bar(y, 0.6)
  }
  if (issued?.note) {
    for (const v of wrap(issued.note, 507)) {
      if (y + 24 > end) page()
      y += 17
      text(v, 44, y)
    }
    y += 12
  }
  if (delivery) {
    if (y + 95 > end) page()
    y += 35
    text('Ware erhalten', 44, y, 10, bold)
    y += 38
    bar(y, 1, line, 44, 174)
    bar(y, 1, line, 255, 296)
    text('Ort und Datum', 44, y + 14, 9, normal, gray)
    text('Name und Unterschrift', 255, y + 14, 9, normal, gray)
  } else {
    check(summary, 'Beträge prüfen')
    const work = laborSummary(lines),
      driving = travelNet(lines)
    const detail = [
      ...(work.hours
        ? [['Arbeitslohn (' + String(work.hours).replace('.', ',') + ' Std.)', amount(work.net)]]
        : []),
      ...(driving ? [['Anfahrt', amount(driving)]] : []),
      ...(work.hours || driving
        ? [['Material und Sonstiges', amount(summary.net - work.net - driving)]]
        : []),
      ...(l.small
        ? []
        : [
            ['Nettosumme', amount(summary.net)],
            ...[...rates].map(([group, base]) => {
              const [code, rate] = group.split(' ') as [keyof typeof categories, string]
              return [
                (code === 'S' ? 'USt ' + rate + ' %' : categories[code].total) + ' auf ' + amount(base),
                amount(Math.round((base * Number(rate)) / 100)),
              ]
            }),
          ]),
    ]
    // § 14 Abs. 4 Nr. 8 and § 14a UStG: print every reason for invoicing without VAT.
    const notes = (
      l.small
        ? [smallText]
        : [
            ...new Set(
              lines.filter((r) => categoryOf(r) !== 'S').map((r) => reasonOf(r, false, l.euService))
            ),
          ]
    ).flatMap((v) => wrap(v, 507, 10, bold))
    if (y + 120 + detail.length * 18 + notes.length * 14 > end) page()
    y += 24
    if (notes.length) {
      for (const v of notes) {
        text(v, 44, y, 10, bold)
        y += 14
      }
      y += 8
    }
    for (const [key, value] of detail) {
      if (y + 18 > end) page()
      text(key, 284, y, 9, normal, gray)
      text(value, 543, y, 10, normal, ink, true)
      y += 18
    }
    if (y + (l.giro ? 184 : 100) > end) page()
    bar(y - 4, 33, pale, 275, 276)
    bar(y - 4, 33, accent, 275, 3)
    text('Gesamtbetrag', 286, y + 17, 11, bold)
    text(amount(summary.gross), 543, y + 17, 13, bold, ink, true)
    y += 56
    if (cancel)
      for (const v of [
        ...wrap('Storno zur Rechnung ' + l.number + ' vom ' + day(l.date) + '.', 507, 10, bold),
        ...wrap('Grund: ' + cancel.reason, 507, 9),
        ...wrap('Der Rechnungsbetrag wird nicht mehr gefordert.', 507, 9),
      ]) {
        text(v, 44, y, v.startsWith('Storno') ? 10 : 9, v.startsWith('Storno') ? bold : normal)
        y += 15
      }
    else if (issued) text('Vielen Dank für Ihren Auftrag.', 44, y, 10, bold)
    else if (quote) text('Angebot gültig bis ' + day(i.due), 44, y, 10, bold)
    else {
      if (l.giro) {
        const payload = giroText(l.company, paper.iban, l.number, i.cents)
        check(payload, 'QR-Daten prüfen')
        const code = qrcode(0, 'M')
        code.addData(String.fromCharCode(...new TextEncoder().encode(payload)), 'Byte')
        code.make()
        const n = code.getModuleCount(),
          side = 92,
          cell = side / n
        for (let r = 0; r < n; r++) {
          for (let c = 0; c < n; c++) {
            if (!code.isDark(r, c)) continue
            const first = c
            while (c + 1 < n && code.isDark(r, c + 1)) c++
            bar(
              y + cell * r,
              cell + 0.035,
              rgb(0, 0, 0),
              448 + first * cell,
              (c - first + 1) * cell + 0.035
            )
          }
        }
        text('SEPA-Überweisung', 494, y + 110, 8, normal, gray, true)
      }
      text('Zahlung bis ' + day(i.due), 44, y, 10, bold)
      y += 17
      text('IBAN  ' + paper.iban, 44, y, 10)
      for (const part of wrap('Verwendungszweck  ' + l.number, 507, 9)) {
        y += 14
        text(part, 44, y, 9, normal, gray)
      }
    }
  }
  const pages = doc.getPages()
  pages.forEach((page, index) => {
    p = page
    bar(end + 24, 1)
    legal.forEach((v, n) => text(v, 44, end + 44 + n * 11, 8, normal, gray))
    text(index + 1 + ' / ' + pages.length, 551, end + 44, 9, bold, gray, true)
  })
  return doc.save()
}

export async function timePDF(
  company: string,
  j: import('./jobs.ts').Job,
  filter: Parameters<typeof import('./timesheet.ts').customerTime>[1],
  fonts?: Uint8Array[]
) {
  const { customerTime } = await import('./timesheet.ts')
  const rows = customerTime(j, filter)
  check(rows.length > 0 && rows.length <= 500, 'Für das PDF 1 bis 500 berechenbare Zeiten auswählen.')
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const [normal, bold] = await Promise.all(
    (fonts ?? (await loadFonts())).map((f) => doc.embedFont(f, { subset: true }))
  )
  doc.setTitle('Stundennachweis ' + j.number)
  const supported = new Set(normal.getCharacterSet())
  function wrap(text: string, width: number) {
    const lines: string[] = []
    let line = ''
    for (const char of text.replace(/\s+/gu, ' ').trim()) {
      check(supported.has(char.codePointAt(0)!), 'Schriftzeichen im Stundennachweis prüfen.')
      if (normal.widthOfTextAtSize(line + char, 10) > width) {
        lines.push(line)
        line = ''
      }
      line += char
    }
    if (line) lines.push(line)
    return lines
  }
  const durationLabel = (n: number) => Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0')
  let p: PDFPage,
    y = 0
  function draw(value: string, x: number, dy = 0, size = 10, font = normal, color = ink) {
    p.drawText(value, { x, y: y - dy, font, size, color })
  }
  function start() {
    p = doc.addPage([595, 842])
    y = 790
    draw('Stundennachweis', 44, 0, 20, bold)
    draw('Seite ' + doc.getPageCount(), 494, 0, 10, normal, gray)
    y -= 26
    for (const value of [company, 'Kunde · ' + j.customer, 'Auftrag · ' + j.number + ' · ' + j.title]) {
      for (const text of wrap(value, 500)) {
        draw(text, 44)
        y -= 14
      }
    }
    y -= 20
    p.drawRectangle({ x: 40, y: y - 8, width: 515, height: 25, color: pale })
    for (const [x, t] of [
      [44, 'Datum'],
      [112, 'Von – Bis'],
      [195, 'Pause'],
      [252, 'Tätigkeit'],
      [490, 'Std:Min'],
    ] as const)
      draw(t, x, 0, 10, bold)
    y -= 27
  }
  start()
  for (const r of rows) {
    const lines = wrap(r.task, 225)
    if (r.clockChange)
      lines.push('Zeitumstellung ' + (r.clockChange > 0 ? '+' : '') + r.clockChange + ' min')
    const height = lines.length * 14 + 12
    if (y - height < 60) start()
    draw(day(r.date), 44)
    draw(r.from + ' – ' + r.to, 112)
    draw(r.pause + ' min', 195)
    lines.forEach((v, i) => draw(v, 252, i * 14))
    draw(durationLabel(r.minutes), 490, 0, 10, bold)
    y -= height
  }
  if (y < 148) start()
  draw('Arbeitszeit gesamt', 44, 0, 12, bold)
  draw(durationLabel(rows.reduce((n, r) => n + r.minutes, 0)), 490, 0, 12, bold)
  for (const [x, t] of [
    [44, 'Datum, Unterschrift Auftragnehmer'],
    [314, 'Datum, Unterschrift Auftraggeber'],
  ] as const) {
    p!.drawRectangle({ x, y: y - 55, width: 230, height: 1, color: gray })
    draw(t, x, 70, 10, normal, gray)
  }
  return doc.save()
}
