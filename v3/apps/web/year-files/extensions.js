const AppConfig = Store.config
function appFeatureEnabled(k) {
  return (
    AppConfig.features[k] !== false &&
    (k !== 'receipt-position' || AppConfig.features['receipt-number'] !== false)
  )
}
function receiptOptions() {
  return ReceiptFields.fromFeatures(AppConfig.features)
}
function receiptHeader() {
  var label = ReceiptFields.label(receiptOptions())
  return label ? '<th>' + esc(label) + '</th>' : ''
}
function receiptCell(b) {
  return receiptOptions().receiptNumber
    ? '<td>' + esc(ReceiptFields.value(b, receiptOptions())) + '</td>'
    : ''
}
/* Lesender, mandantenbezogener Zugriff auf alle Jahresjournale. */
function loadAllClientBookings(a) {
  var mandant = Store.getMandant(),
    ids = S.abschluesse.filter(function (x) {
      return x.id !== a.id && x.art === 'JAHRESABSCHLUSS'
    })
  return Promise.all(
    ids.map(function (x) {
      return Store.ladeAbschluss(x.id).then(function (ab) {
        if (!ab) throw Error('Abschluss nicht lesbar: ' + x.id)
        return ab.buchungen || []
      })
    })
  ).then(function (arr) {
    if (mandant !== Store.getMandant()) throw Error('Mandant wurde gewechselt.')
    return (a.buchungen || []).concat.apply(a.buchungen || [], arr)
  })
}
function bindBookingSearch(m, a, waehleKonto, waehleVorlage) {
  var input = m.querySelector('#bookingSearch'),
    box = m.querySelector('#bookingSearchHits')
  if (!input) return
  var data = null,
    pending = null
  function show() {
    if (!input.isConnected) return
    var q = input.value
    if (!q.trim()) {
      box.innerHTML = ''
      return
    }
    if (!data) {
      box.textContent = 'Lade Buchungen aller Geschäftsjahre …'
      if (!pending)
        pending = loadAllClientBookings(a)
          .then(function (bs) {
            data = bs
            show()
          })
          .catch(function (e) {
            box.textContent = e.message
            pending = null
          })
      return
    }
    var hits = BookingUtils.search(data, q, AppConfig.maxResults)
    if (!hits.length) {
      box.textContent = 'Keine Treffer.'
      return
    }
    box.innerHTML =
      '<table class="liste"><thead><tr><th>Datum</th><th>Buchungstext</th><th>Soll</th><th>Haben</th><th>Betrag</th><th></th></tr></thead><tbody>' +
      hits
        .map(function (b, i) {
          return (
            '<tr><td>' +
            esc(datumDe(b.datum)) +
            '</td><td>' +
            esc(b.text || '') +
            '</td><td>' +
            esc(b.soll) +
            '</td><td>' +
            esc(b.haben) +
            '</td><td>' +
            esc(journalGeld(b.betrag)) +
            '</td><td><button class="btn btn-sm" data-copy="' +
            i +
            '">Kopieren</button></td></tr>'
          )
        })
        .join('') +
      '</tbody></table>'
    box.querySelectorAll('[data-copy]').forEach(function (btn) {
      btn.onclick = function () {
        var b = hits[Number(btn.dataset.copy)]
        let draft
        try {
          draft = BookingUtils.copyDraft(a, b)
          if (!SKR04.kontoFinden(b.soll) || !SKR04.kontoFinden(b.haben))
            throw Error('Historisches Konto fehlt im aktuellen Kontenrahmen.')
        } catch (e) {
          return alert(e.message)
        }
        if (a.status === 'FESTGESTELLT') return alert('Abschluss ist festgestellt.')
        var field = function (id) {
          return m.querySelector('#' + id)
        }
        if (
          (field('buDatum').value !== field('buDatum').defaultValue ||
            field('buDatum-de')?.getAttribute('aria-invalid') === 'true' ||
            ['buBetrag', 'buText', 'buSoll', 'buHaben', 'buBelegNr', 'buBelegPos', 'buBeleg'].some(
              function (id) {
                var el = field(id)
                return el && el.value
              }
            )) &&
          !confirm('Die bisherige Eingabe durch die kopierte Buchung ersetzen?')
        )
          return
        field('buDatum').value = draft.datum
        field('buBetrag').value = eingabeWert(Berechnung.buchungsbetrag(draft.betrag))
        field('buText').value = draft.text
        waehleKonto(field('buSoll'), draft.soll)
        waehleKonto(field('buHaben'), draft.haben)
        waehleVorlage(null)
        ;['buBelegNr', 'buBelegPos', 'buBeleg'].forEach(function (id) {
          var el = field(id)
          if (el) el.value = ''
        })
        field('buText').dispatchEvent(new Event('input', { bubbles: true }))
        field('buBetrag').scrollIntoView({ block: 'center' })
        field('buBetrag').focus()
        hinweisToast(
          'Buchung als Vorlage übernommen. Bitte prüfen und mit „Buchung hinzufügen“ speichern.'
        )
      }
    })
  }
  input.oninput = show
}
function showBookingReportDialog(a, kind, kontoDropdown) {
  var journal = kind === 'journal',
    title = journal ? 'Journal als PDF' : 'Sachkonten als PDF'
  var year = String(a.stichtag || a.gjBis).slice(0, 4),
    mNames = [
      'Januar',
      'Februar',
      'März',
      'April',
      'Mai',
      'Juni',
      'Juli',
      'August',
      'September',
      'Oktober',
      'November',
      'Dezember',
    ]
  const start = a.gjVon || year + '-01-01',
    end = a.gjBis || a.stichtag
  const months = BookingReports.periods(start, end, 1)
  const quarters = BookingReports.periods(start, end, 3)
  function choices(ranges, label) {
    return ranges
      .map((r, i) => '<option value="' + i + '">' + label(r.number) + ' ' + r.year + '</option>')
      .join('')
  }
  var margins = [
    ['top', 'Oben', 3.7],
    ['bottom', 'Unten', 3.2],
    ['left', 'Links', 2],
    ['right', 'Rechts', 2],
    ['header', 'Kopf', 1.5],
    ['footer', 'Fuß', 2],
  ]
  dialog(
    '<h2>' +
      title +
      '</h2><div class="btn-reihe" role="tablist"><button class="btn btn-pri" id="bookingReportTab1" role="tab" aria-selected="true">Einstellungen</button><button class="btn" id="bookingReportTab2" role="tab" aria-selected="false">Seitenränder</button></div><div id="bookingReportSettings" role="tabpanel"><div class="booking-report-settings">' +
      '<fieldset><legend>Zeitraum</legend><div class="booking-report-period-row"><label><input type="radio" name="bookingReportPeriod" value="month"> Monat</label> <select id="bookingReportMonth">' +
      choices(months, (n) => mNames[n - 1]) +
      '</select></div><div class="booking-report-period-row"><label><input type="radio" name="bookingReportPeriod" value="quarter"> Quartal</label> <select id="bookingReportQuarter">' +
      choices(quarters, (n) => 'Q' + n) +
      '</select></div><label><input type="radio" name="bookingReportPeriod" value="year" checked> Wirtschaftsjahr</label></fieldset>' +
      '<fieldset><legend>Auswertungsbereich</legend><label><input type="radio" name="bookingReportScope" value="stack"> Stapel</label><label><input type="radio" name="bookingReportScope" value="journal"> Journal</label><label><input type="radio" name="bookingReportScope" value="all" checked> Alle Buchungen</label></fieldset>' +
      '<fieldset><legend>Format (A4)</legend><label><input type="radio" name="bookingReportOrient" value="portrait"> Hoch</label><label><input type="radio" name="bookingReportOrient" value="landscape" checked> Quer</label></fieldset></div>' +
      (journal
        ? ''
        : '<fieldset><legend>Kontenauswahl</legend><label><input type="radio" name="bookingReportAccounts" value="all" checked> Alle bebuchten Konten</label><label><input type="radio" name="bookingReportAccounts" value="range"> Konten von/bis</label><div class="gitter g2">' +
          feldWrap('Von Konto', '', kontoDropdown('id="bookingReportAccountFrom"', '')) +
          feldWrap('Bis Konto', '', kontoDropdown('id="bookingReportAccountTo"', '')) +
          '</div></fieldset>') +
      '<div class="karte-hint">Umsatzsteuer wird nur als Teil der vorhandenen Buchungssätze ausgewiesen; separate USt-Konten/Beträge liegen nicht je Satz vor.</div></div>' +
      '<div id="bookingReportMargins" hidden role="tabpanel"><div class="gitter g2">' +
      margins
        .map(function (v) {
          return feldWrap(
            v[1],
            'cm',
            '<input id="bookingReportMargin-' +
              v[0] +
              '" type="number" min="0" max="10" step="0.1" value="' +
              v[2] +
              '">'
          )
        })
        .join('') +
      '</div><button class="btn" id="bookingReportResetMargins">Seitenränder zurücksetzen</button></div><div class="btn-reihe"><button class="btn" id="bookingReportCancel">Abbrechen</button><button class="btn btn-pri" id="bookingReportGo">PDF erstellen</button></div>'
  )
  var d = document.getElementById('dialogBox'),
    get = function (id) {
      return d.querySelector('#' + id)
    },
    radio = function (n) {
      return d.querySelector('[name="' + n + '"]:checked').value
    }
  function tab(i) {
    get('bookingReportSettings').hidden = i !== 1
    get('bookingReportMargins').hidden = i !== 2
    ;[1, 2].forEach(function (n) {
      get('bookingReportTab' + n).classList.toggle('btn-pri', n === i)
      get('bookingReportTab' + n).setAttribute('aria-selected', String(n === i))
    })
  }
  get('bookingReportTab1').onclick = function () {
    tab(1)
  }
  get('bookingReportTab2').onclick = function () {
    tab(2)
  }
  get('bookingReportCancel').onclick = dialogZu
  get('bookingReportResetMargins').onclick = function () {
    margins.forEach(function (v) {
      get('bookingReportMargin-' + v[0]).value = v[2]
    })
  }
  get('bookingReportGo').onclick = function () {
    try {
      const per = radio('bookingReportPeriod')
      const { from, to } =
        per === 'month'
          ? months[get('bookingReportMonth').selectedIndex]
          : per === 'quarter'
            ? quarters[get('bookingReportQuarter').selectedIndex]
            : { from: start, to: end }
      var o = Object.assign(
        {
          kind: kind,
          from: from,
          to: to,
          scope: radio('bookingReportScope'),
          orientation: radio('bookingReportOrient'),
          margins: {},
        },
        receiptOptions()
      )
      margins.forEach(function (v) {
        var raw = get('bookingReportMargin-' + v[0]).value
        if (raw === '') throw Error('Seitenrand fehlt.')
        o.margins[v[0]] = Number(raw)
      })
      if (!journal && radio('bookingReportAccounts') === 'range') {
        o.accountFrom = get('bookingReportAccountFrom').value
        o.accountTo = get('bookingReportAccountTo').value
        if (!o.accountFrom || !o.accountTo || Number(o.accountFrom) > Number(o.accountTo))
          throw Error('Bitte gültigen Kontenbereich wählen.')
      }
      var bytes = BookingReports.generate(a, S.unternehmen || {}, o, function (nr) {
        var k = SKR04.kontoFinden(nr)
        return k ? k.name : ((S.unternehmen || {}).kontenNamen || {})[nr] || ''
      })
      ladeDatei(
        bytes,
        (journal ? 'Buchungsjournal' : 'Sachkonten') + '_' + from + '_' + to + '.pdf',
        'application/pdf'
      )
      dialogZu()
    } catch (e) {
      alert('Ausgabe fehlgeschlagen: ' + e.message)
    }
  }
}

function receiptInputs(prefix, b) {
  const opts = receiptOptions()
  function input(label, suffix, value) {
    return feldWrap(
      label,
      suffix === 'BelegNr' ? 'optional, nur Ziffern · DATEV bis 36 Stellen' : 'optional, nur Ziffern · DATEV mit Text bis 60 Zeichen',
      '<input id="' +
        prefix +
        suffix +
        '" inputmode="numeric" pattern="[0-9]*" value="' +
        esc(value || '') +
        '">'
    )
  }
  return (
    (opts.receiptNumber ? input('Belegnummer', 'BelegNr', b.belegnummer) : '') +
    (opts.receiptPosition ? input('Belegposition', 'BelegPos', b.belegposition) : '')
  )
}
function readReceipt(m, prefix, b) {
  try {
    for (const [suffix, prop] of [
      ['BelegNr', 'belegnummer'],
      ['BelegPos', 'belegposition'],
    ]) {
      const field = m.querySelector('#' + prefix + suffix)
      if (field && (field.value || prefix === 'bue')) b[prop] = BookingUtils.digits(field.value)
    }
    const warning = Datev.belegHinweis(b, receiptOptions())
    return !warning || confirm(warning + '\nTrotzdem speichern?')
  } catch (err) {
    alert(err.message)
    return false
  }
}

function bindAccounts(m, a, render) {
  const field = (id) => m.querySelector('#' + id)
  const firm = S.unternehmen
  // Save a copy. Failed validation must not leak pending changes into the next save.
  async function save(changes) {
    if (!firm) return alert('Bitte zuerst die Unternehmensdaten anlegen.')
    try {
      const updated = await Store.speichereUnternehmen({ ...firm, ...changes })
      if (S.unternehmen !== firm) return
      S.unternehmen = updated
      SKR04.setEigene(updated.eigeneKonten, updated.kontenNamen)
      if (S.aktiv === a && S.view === 'buchhaltung') render()
    } catch (e) {
      fehlerToast(e)
    }
  }
  const aliases = firm?.kontenNamen || {}
  const changeName = (nr, name) => {
    if (!nr) return alert('Konto wählen.')
    const next = { ...aliases }
    if (name) next[nr] = name
    else delete next[nr]
    return save({ kontenNamen: next })
  }
  field('aliasNr').onchange = () => (field('aliasName').value = aliases[field('aliasNr').value] || '')
  field('aliasSave').onclick = () => changeName(field('aliasNr').value, field('aliasName').value.trim())
  m.querySelectorAll('[data-aliasdel]').forEach(
    (btn) => (btn.onclick = () => changeName(btn.dataset.aliasdel, ''))
  )
  const own = firm?.eigeneKonten || []
  let edit
  m.querySelectorAll('[data-ekedit]').forEach(
    (btn) =>
      (btn.onclick = () => {
        edit = own[Number(btn.dataset.ekedit)]
        field('ekNr').value = edit.nr
        field('ekNr').readOnly = true
        field('ekName').value = edit.name
        const select = field('ekVorlage')
        select.value = edit.vorlage
        if (select.selectedIndex < 0)
          select.add(new Option(edit.vorlage + ' · gespeicherte Zuordnung', edit.vorlage, true, true))
        select.disabled = Store.usedAccount(edit.nr)
        field('ekAdd').textContent = 'Konto speichern'
        field('ekName').focus()
      })
  )
  field('ekAdd').onclick = () => {
    const nr = field('ekNr').value.trim(),
      name = field('ekName').value.trim(),
      vorlage = field('ekVorlage').value
    if (!/^\d+$/.test(nr) || !name)
      return alert('Bitte numerische Kontonummer und Bezeichnung eingeben.')
    if (!edit && Store.connectedCompany() && nr.length !== 4)
      return alert('Das V3-Journal benötigt vierstellige Kontonummern.')
    if (!edit && SKR04.kontoFinden(nr)) return alert('Konto ' + nr + ' gibt es bereits.')
    const v = SKR04.standardKonto(vorlage)
    let item
    if (edit && edit.vorlage === vorlage) item = { ...edit, name }
    else {
      if (!v || v.seite === 'EBK') return alert('Bitte ein Vorlagenkonto wählen.')
      item = { nr, name, vorlage, seite: v.seite, pos: v.pos, kat: v.kat }
    }
    return save({ eigeneKonten: edit ? own.map((k) => (k === edit ? item : k)) : [...own, item] })
  }
  m.querySelectorAll('[data-ekdel]').forEach(
    (btn) =>
      (btn.onclick = () => {
        const k = own[Number(btn.dataset.ekdel)]
        if (Store.usedAccount(k.nr)) return alert('Das Konto ist bereits bebucht.')
        if (confirm('Eigenes Konto löschen?')) return save({ eigeneKonten: own.filter((x) => x !== k) })
      })
  )
}

// A V3-generated cancellation can already exceed DATEV's limit before adding
// a receipt prefix. Only shorten unpositioned copies with explicit consent.
function datevExport(a, company) {
  company = { ...company, eigeneKonten: S.unternehmen?.eigeneKonten }
  const opts = receiptOptions()
  if (!opts.receiptPosition) return Datev.erzeuge(a, company, opts)
  const long = (b) => !b.belegposition && (String(b.text || '').length > 60 || /[\r\n]/.test(b.text))
  const count = a.buchungen.filter(long).length
  if (!count) return Datev.erzeuge(a, company, opts)
  if (
    !confirm(
      count +
        ' Buchungstext(e) ohne Belegposition überschreiten die DATEV-Vorgabe. Nur für die DATEV-Datei auf eine Zeile mit höchstens 60 Zeichen kürzen? Das Journal bleibt vollständig.'
    )
  )
    throw Error('Export abgebrochen.')
  const buchungen = a.buchungen.map((b) =>
    long(b)
      ? {
          ...b,
          text: String(b.text)
            .replace(/[\r\n\t]+/g, ' ')
            .slice(0, 60)
            .replace(/[\uD800-\uDBFF]$/, ''),
        }
      : b
  )
  return Datev.erzeuge({ ...a, buchungen }, company, opts)
}
