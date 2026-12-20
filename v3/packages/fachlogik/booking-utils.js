;(function (root, factory) {
  const api = factory()
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.BookingUtils = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'
  function digits(v) {
    if (v == null || v === '') return ''
    if (typeof v === 'number' && !Number.isSafeInteger(v))
      throw Error('Belegangabe außerhalb des Zahlenbereichs')
    const s = String(v)
    if (!/^\d+$/.test(s)) throw Error('Belegnummer und Belegposition dürfen nur Ziffern enthalten.')
    return s
  }
  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/ß/g, 'ss')
  }
  function search(bookings, q, max = 10) {
    const terms = norm(q).trim().split(/\s+/).filter(Boolean)
    if (!terms.length) return []
    return bookings
      .filter((b) => terms.every((t) => norm(b.text).includes(t)))
      .sort((a, b) => String(a.datum).localeCompare(String(b.datum)))
      .slice(-max)
  }
  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
    const d = new Date(s + 'T00:00:00Z')
    return !isNaN(d) && d.toISOString().slice(0, 10) === s
  }
  function copyDate(a, b) {
    const end = a.gjBis || a.stichtag
    if (!validDate(end) || !validDate(b.datum)) throw Error('Ungültiges Buchungsdatum')
    const january = end.slice(0, 4) + '-01-01'
    const start = a.gjVon || january
    const inPeriod = (s) => validDate(s) && s >= start && s <= end
    // Bei abweichendem Geschäftsjahr gehört der Erfassungsmonat eventuell zum Vorjahr.
    const ref = inPeriod(a.letztesErfassungsdatum)
      ? a.letztesErfassungsdatum
      : (a.buchungen || []).findLast((x) => inPeriod(x.datum))?.datum || january
    const [year, month] = ref.split('-')
    const day = Number(b.datum.slice(8, 10))
    const max = new Date(Date.UTC(+year, +month, 0)).getUTCDate()
    const datum = year + '-' + month + '-' + String(Math.min(day, max)).padStart(2, '0')
    if (!inPeriod(datum)) throw Error('Datum liegt außerhalb des Geschäftsjahres.')
    return datum
  }
  function copyDraft(a, b) {
    return {
      datum: copyDate(a, b),
      soll: b.soll,
      haben: b.haben,
      text: b.text || '',
      betrag: b.betrag,
      belegnummer: '',
      belegposition: '',
    }
  }
  function decode(bytes, encoding) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
    const bom =
      b[0] === 255 && b[1] === 254
        ? 'utf-16le'
        : b[0] === 254 && b[1] === 255
          ? 'utf-16be'
          : b[0] === 239 && b[1] === 187 && b[2] === 191
            ? 'utf-8'
            : null
    // Never reinterpret a marked, malformed file as ANSI. Misreading the BU header changes postings.
    if (bom) {
      if (encoding !== 'auto' && encoding !== bom)
        throw Error('Zeichensatz passt nicht zur Dateikennung. Bitte ' + bom + ' wählen.')
      try {
        return { text: new TextDecoder(bom, { fatal: true }).decode(b), encoding: bom }
      } catch {
        throw Error('Datei ist als ' + bom + ' gekennzeichnet, enthält aber ungültige Zeichen.')
      }
    }
    if (encoding === 'auto') {
      try {
        return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), encoding: 'utf-8' }
      } catch {
        encoding = 'windows-1252'
      }
    }
    if (encoding === 'windows-1252' || encoding === 'iso-8859-1') {
      const ext = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'
      let text = ''
      for (const n of b) text += n >= 128 && n < 160 ? ext[n - 128] : String.fromCharCode(n)
      return { text, encoding }
    }
    return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes), encoding }
  }
  // Kontoauszüge ohne Kennzeichnung kommen auch aus Windows-Programmen.
  // Bei XML ist die angegebene Kodierung maßgeblich. Eine kaputte Referenz
  // kann sonst zwei unterschiedliche Umsätze wie eine Dublette aussehen lassen.
  function decodeBank(bytes, format) {
    let { text, encoding } = decode(bytes, 'auto')
    if (format === 'camt' || format === 'ibkr') {
      const declaration = /^\s*<\?xml\s+[^?]*?\bencoding\s*=\s*(["'])([^"']+)\1/i.exec(text)
      const value = declaration?.[2].toLowerCase()
      if (value === 'windows-1252' || value === 'iso-8859-1') {
        text = decode(bytes, value).text
      } else if (value) {
        const utf16 = encoding === 'utf-16le' || encoding === 'utf-16be'
        if (value !== encoding && !(utf16 && value === 'utf-16') &&
            !(value === 'utf8' && encoding === 'utf-8'))
          throw Error('XML-Zeichensatz und Datei passen nicht zusammen. Auszug als UTF-8 exportieren.')
      } else if (encoding === 'windows-1252') {
        throw Error('XML ohne Zeichensatzangabe als UTF-8 exportieren.')
      }
    }
    if (/[\u0000\ufffd]/.test(text))
      throw Error('Unlesbare Zeichen im Kontoauszug. Datei und Zeichensatz prüfen.')
    return text
  }
  // Shared predicate for journal row actions and bulk deletion.
  function canDelete(b) {
    return !!b && !b.fest
  }
  function deleteBookings(bookings, targets) {
    const selected = new Set(targets)
    // An imported reversal can refer to an open original. Keep that original
    // while the reference exists, just as for deletion of a single journal row.
    const referenced = new Set(bookings.filter((b) => b.stornoVon).map((b) => b.stornoVon))
    const removed = bookings.filter((b) => selected.has(b) && canDelete(b) && !referenced.has(b.id))
    const removedSet = new Set(removed)
    const remaining = bookings.filter((b) => !removedSet.has(b))
    const affected = new Set(removed.filter((b) => b.stornoVon).map((b) => b.stornoVon))
    const survivingReversals = new Set(remaining.filter((b) => b.stornoVon).map((b) => b.stornoVon))
    // Only undo cancellation metadata if the last reversal of an original
    // is removed. Never change fixed booking content or its chain hash.
    return {
      removed,
      bookings: remaining.map((b) =>
        affected.has(b.id) && !survivingReversals.has(b.id) ? { ...b, storniert: false } : b
      ),
    }
  }
  return { digits, norm, search, validDate, copyDate, copyDraft, decode, decodeBank, canDelete, deleteBookings }
})
