;(function (root, factory) {
  const node = typeof module !== 'undefined' && module.exports
  const api = factory(
    node ? require('./date-ui') : root.DateUI,
    node ? require('./receipt-fields') : root.ReceiptFields,
    (v) => (node ? require('./berechnung.js') : root.Berechnung).buchungsbetrag(v)
  )
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.BookingReports = api
})(typeof self !== 'undefined' ? self : this, function (DateUI, ReceiptFields, amount) {
  'use strict'
  const money = (n) =>
    (n / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  function localToday() {
    const d = new Date()
    return (
      String(d.getFullYear()).padStart(4, '0') +
      '-' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0')
    )
  }
  const cents = (b) => Math.round(amount(b.betrag) * 100)
  // Fiscal years can intersect two distinct first quarters or even two
  // occurrences of the same month. Keep both, clipped to their actual dates.
  function periods(from, to, step) {
    const ranges = []
    const index = (s) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1
    if (
      ![1, 3].includes(step) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(from) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(to) ||
      from > to
    )
      throw Error('Zeitraum des Geschäftsjahres prüfen.')
    for (let i = index(from) - (index(from) % step); i <= index(to); i += step) {
      const year = Math.floor(i / 12),
        month = i % 12
      const start = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
      const end = new Date(Date.UTC(year, month + step, 0)).toISOString().slice(0, 10)
      ranges.push({
        year,
        number: month / step + 1,
        from: start < from ? from : start,
        to: end > to ? to : end,
      })
    }
    return ranges
  }
  function select(a, o) {
    return (a.buchungen || [])
      .filter(
        (b) =>
          b.datum >= o.from &&
          b.datum <= o.to &&
          (o.scope === 'all' || (o.scope === 'journal' ? b.fest : !b.fest))
      )
      .slice()
      .sort((x, y) => x.datum.localeCompare(y.datum))
  }
  function groups(a, o, kontoName = () => '') {
    const receipt = ReceiptFields.options(o)
    const receiptCells = (b) => (receipt.receiptNumber ? [ReceiptFields.value(b, receipt)] : [])
    const bu = select(a, o)
    if (o.kind === 'journal')
      return [
        {
          title: 'Buchungsjournal',
          rows: bu.map((b, i) => ({
            cells: [
              DateUI.format(b.datum),
              String(i + 1),
              ...receiptCells(b),
              b.text || '',
              money(cents(b)),
              b.soll,
              money(cents(b)),
              b.haben,
              money(cents(b)),
              '',
              '',
              '',
              '',
            ],
            s: cents(b),
            h: cents(b),
          })),
        },
      ]
    const all = (a.buchungen || []).filter(
      (b) => b.datum <= o.to && (o.scope === 'all' || (o.scope === 'journal' ? b.fest : !b.fest))
    )
    const accounts = [...new Set(all.flatMap((b) => [b.soll, b.haben]))]
      .filter(
        (k) =>
          (!o.accountFrom || Number(k) >= Number(o.accountFrom)) &&
          (!o.accountTo || Number(k) <= Number(o.accountTo))
      )
      .sort((x, y) => Number(x) - Number(y))
    return accounts.map((k) => {
      let balance = all
        .filter((b) => b.datum < o.from)
        .reduce((n, b) => n + (b.soll === k ? cents(b) : 0) - (b.haben === k ? cents(b) : 0), 0)
      const opening = balance
      const name = String(kontoName(k) || '').trim()
      return {
        title: 'Sachkonto ' + k + (name ? ' – ' + name : ''),
        opening,
        rows: bu
          .filter((b) => b.soll === k || b.haben === k)
          .map((b) => {
            const s = b.soll === k ? cents(b) : 0,
              h = b.haben === k ? cents(b) : 0
            balance += s - h
            return {
              cells: [
                DateUI.format(b.datum),
                ...receiptCells(b),
                b.text || '',
                b.soll === k ? b.haben : b.soll,
                s ? money(s) : '',
                h ? money(h) : '',
                money(balance),
              ],
              s,
              h,
            }
          }),
      }
    })
  }
  // Standard-PDF-Schriften, WinAnsi; nicht darstellbare Zeichen werden explizit
  // als Fehler gemeldet, statt Buchungstexte unbemerkt zu verändern.
  const special = '€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ'
  function pdfString(s) {
    let out = ''
    for (const c of String(s).replace(/[\r\n\t]/g, ' ')) {
      let n = c.codePointAt(0)
      if (n < 32 || n > 255 || (n >= 128 && n < 160)) {
        const i = special.indexOf(c)
        if (i < 0) throw Error('Zeichen nicht in PDF-Schrift verfügbar: ' + c)
        n = 128 + i
      }
      out += '\\' + n.toString(8).padStart(3, '0')
    }
    return '(' + out + ')'
  }
  const metrics = [
    [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
      556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
      611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
      667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
      222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
      761, 556, 761, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 761, 611, 761, 761, 222,
      222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 761, 500, 667, 278, 333, 556, 556, 556,
      556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 556, 537, 278,
      333, 333, 365, 556, 834, 834, 834, 611, 667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667,
      667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667,
      667, 611, 556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278, 556,
      556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
    ],
    [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
      556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
      611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
      667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556,
      278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
      761, 556, 761, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 761, 611, 761, 761, 278,
      278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 761, 500, 667, 278, 333, 556, 556, 556,
      556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 611, 556, 278,
      333, 333, 365, 556, 834, 834, 834, 611, 722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667,
      667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667,
      667, 611, 556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278, 611,
      611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556,
    ],
  ]
  function width(s, size, bold = false) {
    return [...String(s)].reduce((w, c) => {
      let n = c.codePointAt(0)
      if (n < 32 || n > 255 || (n >= 128 && n < 160)) {
        const i = special.indexOf(c)
        n = i < 0 ? 63 : 128 + i
      }
      return w + ((metrics[bold ? 1 : 0][n] || 500) * size) / 1000
    }, 0)
  }
  function wrap(s, w, size, bold = false) {
    let rows = [],
      line = ''
    const str = String(s).replace(/[\r\n\t]/g, ' ')
    for (const word of str.split(' ')) {
      if (line && width(line + ' ' + word, size, bold) <= w) {
        line += ' ' + word
        continue
      }
      if (line) {
        rows.push(line)
        line = ''
      }
      for (const c of word) {
        if (line && width(line + c, size, bold) > w) {
          rows.push(line)
          line = ''
        }
        line += c
      }
    }
    rows.push(line)
    return rows
  }
  function generate(a, u, o, kontoName = () => '') {
    if (!o || !/^\d{4}-\d{2}-\d{2}$/.test(o.from) || !/^\d{4}-\d{2}-\d{2}$/.test(o.to) || o.from > o.to)
      throw Error('Ungültiger Zeitraum')
    const landscape = o.orientation === 'landscape',
      W = landscape ? 841.89 : 595.28,
      H = landscape ? 595.28 : 841.89,
      cm = 72 / 2.54
    const m = Object.assign(
      { top: 3.7, bottom: 3.2, left: 2, right: 2, header: 1.5, footer: 2 },
      o.margins
    )
    for (const n of Object.values(m))
      if (!Number.isFinite(n) || n < 0 || n > 10) throw Error('Ungültiger Seitenrand')
    if (m.header >= m.top || m.footer >= m.bottom)
      throw Error('Kopf-/Fußabstand muss kleiner als Seitenrand sein')
    const L = m.left * cm,
      R = W - m.right * cm,
      T = H - m.top * cm,
      B = m.bottom * cm
    if (R - L < 250 || T - B < 100) throw Error('Seitenränder lassen zu wenig Platz')
    const journal = o.kind === 'journal',
      size = landscape ? 8 : 7,
      receipt = ReceiptFields.options(o),
      receiptIndex = journal ? 2 : 1,
      allHeaders = journal
        ? [
            'Belegdatum',
            'Nr.',
            'Beleg / Pos.',
            'Buchungstext',
            'Original',
            'Soll Konto',
            'Soll Betrag',
            'Haben Konto',
            'Haben Betrag',
            'USt Soll Konto',
            'USt Soll Betrag',
            'USt Haben Konto',
            'USt Haben Betrag',
          ]
        : [
            'Datum',
            'Beleg / Pos.',
            'Buchungstext',
            'Gegenkonto',
            'Soll Betrag',
            'Haben Betrag',
            'Saldo',
          ]
    const allWeights = journal
      ? [9, 4, 9, 16, 10, 7, 10, 7, 10, 7, 9, 7, 9]
      : [10, 12, 30, 10, 12, 12, 14]
    allHeaders[receiptIndex] = receipt.receiptPosition ? 'Beleg / Pos.' : 'Belegnr.'
    const columns = allHeaders
        .map((_, i) => i)
        .filter((i) => receipt.receiptNumber || i !== receiptIndex),
      project = (cells) => columns.map((i) => cells[i]),
      headers = project(allHeaders),
      weights = project(allWeights),
      sum = weights.reduce((a, b) => a + b, 0),
      ws = weights.map((w) => ((R - L) * w) / sum)
    let pages = []
    let cmds = [],
      y = 0
    const line = (x1, y1, x2, y2) =>
      cmds.push(`${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`)
    function text(x, y, s, f = size, bold = false, max) {
      s = String(s)
      const w = width(s, f, bold),
        scale = max && w > max ? Math.max(1, (100 * max) / w) : 100
      cmds.push(
        `BT /${bold ? 'F2' : 'F1'} ${f} Tf ${scale.toFixed(2)} Tz 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm ${pdfString(s)} Tj ET`
      )
    }
    function row(cells, bold = false, merge = 0) {
      const wrapped = cells.map((c, i) =>
          (journal ? [0, 1, 4, 6, 8, 10, 12] : [0, 4, 5, 6]).includes(columns[i]) && !bold
            ? [String(c)]
            : wrap(c, ws[i] - 5, size, bold)
        ),
        n = Math.max(...wrapped.map((r) => r.length)),
        height = n * (size + 2) + 5
      if (height > T - B - 100) throw Error('Buchungstext zu lang für eine Seite')
      let x = L
      wrapped.forEach((ls, i) => {
        if (i === 0 || i >= merge) line(x, y, x, y - height)
        ls.forEach((s, j) => {
          const numeric = journal
            ? [1, 4, 6, 8, 10, 12].includes(columns[i])
            : [4, 5, 6].includes(columns[i])
          text(
            numeric ? Math.max(x + 2, x + ws[i] - 3 - width(s, size, bold)) : x + 2,
            y - size - 2 - j * (size + 2),
            s,
            size,
            bold,
            ws[i] - 4
          )
        })
        x += ws[i]
      })
      line(R, y, R, y - height)
      line(L, y, R, y)
      y -= height
      line(L, y, R, y)
      return height
    }
    function start(g, opening) {
      cmds = ['0.4 w']
      pages.push(cmds)
      y = T
      text(L, y, g.title, 14, true, R - L)
      y -= 17
      text(
        L,
        y,
        DateUI.format(o.from) +
          ' – ' +
          DateUI.format(o.to) +
          '   |   ' +
          { all: 'Alle Buchungen', journal: 'Journal (festgeschrieben)', stack: 'Stapel (offen)' }[
            o.scope
          ] +
          '   |   Währung: EUR',
        9,
        false,
        R - L
      )
      y -= 14
      if (!journal) {
        text(L, y, 'Anfangs-/Übertragssaldo: ' + money(opening), 9)
        y -= 13
      }
      if (journal) {
        // Gruppierte Spalten wie im Journal-Vorbild: eine gemeinsame Kopfzeile,
        // darunter Konto/Betrag getrennt.
        const h1 = 13,
          h2 = 15,
          top = y
        line(L, top, R, top)
        let x = L
        const spans = [
          [1, 'Beleg'],
          [1, ''],
          ...(receipt.receiptNumber ? [[1, receipt.receiptPosition ? 'Beleg / Pos.' : 'Beleg']] : []),
          [1, ''],
          [1, 'Original'],
          [2, 'Soll'],
          [2, 'Haben'],
          [2, 'USt.Soll'],
          [2, 'USt.Haben'],
        ]
        let idx = 0
        for (const [count, label] of spans) {
          const w = ws.slice(idx, idx + count).reduce((a, b) => a + b, 0)
          line(x, top, x, top - h1 - h2)
          text(
            x + Math.max(2, (w - width(label, size, true)) / 2),
            top - size - 2,
            label,
            size,
            true,
            w - 4
          )
          idx += count
          x += w
        }
        line(R, top, R, top - h1 - h2)
        let xx = L
        const sub = project([
          'Datum',
          'Nr.',
          'Nr.',
          'Buchungstext',
          'Buchung',
          'Konto',
          'Betrag',
          'Konto',
          'Betrag',
          'Konto',
          'Betrag',
          'Konto',
          'Betrag',
        ])
        sub.forEach((v, i) => {
          line(xx, top - h1, xx, top - h1 - h2)
          text(xx + 2, top - h1 - size - 2, v, size, true, ws[i] - 4)
          xx += ws[i]
        })
        line(L, top - h1, R, top - h1)
        line(L, top - h1 - h2, R, top - h1 - h2)
        y -= h1 + h2
      } else row(headers, true)
    }
    const gs = groups(a, o, kontoName)
    if (!gs.length) gs.push({ title: journal ? 'Buchungsjournal' : 'Sachkonten', opening: 0, rows: [] })
    for (const g of gs) {
      let s = 0,
        h = 0,
        opening = g.opening || 0
      start(g, opening)
      function total(label) {
        let cells = journal
          ? ['', '', '', '', '', '', money(s), '', money(h), '', '', '', '']
          : ['', '', '', '', money(s), money(h), money(opening + s - h)]
        const yy = y,
          merge = receipt.receiptNumber ? 3 : 2
        row(project(cells), true, merge)
        text(L + 2, yy - size - 2, label, size, true, ws.slice(0, merge).reduce((a, b) => a + b, 0) - 5)
      }
      for (const r of g.rows) {
        const rh = Math.max(...r.cells.map((c, i) => wrap(c, ws[i] - 5, size).length)) * (size + 2) + 5
        if (y - rh < B + 44) {
          total('Zwischensumme')
          start(g, opening + s - h)
        }
        row(r.cells)
        s += r.s
        h += r.h
      }
      total('Gesamtsumme')
    }
    pages.forEach((p, i) => {
      cmds = p
      const yy = H - m.header * cm
      text(
        L,
        yy,
        [u.name, u.strasse, [u.plz, u.ort].filter(Boolean).join(' ')].filter(Boolean).join(', '),
        9,
        false,
        R - L - 85
      )
      text(R - 75, yy, 'Seite ' + (i + 1) + ' / ' + pages.length, 9)
      line(L, yy - 5, R, yy - 5)
      const fy = m.footer * cm
      line(L, fy + 8, R, fy + 8)
      text(L, fy - 3, 'Erstellt am ' + DateUI.format(localToday()) + ' mit OpenBilanz', 9)
      if (journal)
        text(
          L,
          fy - 14,
          'USt-Spalten: keine separate Steueraufteilung je Buchung gespeichert.',
          7,
          false,
          R - L
        )
    })
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    ]
    const kids = []
    pages.forEach((p) => {
      const id = objs.length + 1,
        k = id + 1
      kids.push(id + ' 0 R')
      const content = p.join('\n') + '\n'
      objs.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${k} 0 R >>`,
        `<< /Length ${content.length} >>\nstream\n${content}endstream`
      )
    })
    objs[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`
    let pdf = '%PDF-1.4\n',
      offset = [0]
    objs.forEach((obj, i) => {
      offset.push(pdf.length)
      pdf += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
    })
    const xref = pdf.length
    pdf +=
      'xref\n0 ' +
      offset.length +
      '\n0000000000 65535 f \n' +
      offset
        .slice(1)
        .map((n) => String(n).padStart(10, '0') + ' 00000 n \n')
        .join('') +
      'trailer\n<< /Size ' +
      offset.length +
      ' /Root 1 0 R >>\nstartxref\n' +
      xref +
      '\n%%EOF\n'
    return new TextEncoder().encode(pdf)
  }
  return { periods, select, groups, generate }
})
