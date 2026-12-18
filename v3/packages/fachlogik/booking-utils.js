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
    const year = String(a.stichtag || a.gjBis).slice(0, 4)
    const last = (a.buchungen || [])
      .slice()
      .reverse()
      .find((x) => validDate(x.datum))
    const month = (a.letztesErfassungsdatum || (last && last.datum) || '').slice(5, 7) || '01'
    let day = Number(String(b.datum).slice(8, 10))
    if (!day || !/^\d{4}$/.test(year)) throw Error('Ungültiges Buchungsdatum')
    const max = new Date(Date.UTC(+year, +month, 0)).getUTCDate()
    const datum = year + '-' + month + '-' + String(Math.min(day, max)).padStart(2, '0')
    if (!validDate(datum) || datum < (a.gjVon || year + '-01-01') || datum > (a.gjBis || a.stichtag))
      throw Error('Datum liegt außerhalb des Geschäftsjahres.')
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
    if (encoding === 'auto') {
      const b = new Uint8Array(bytes)
      if (b[0] === 255 && b[1] === 254) encoding = 'utf-16le'
      else if (b[0] === 254 && b[1] === 255) encoding = 'utf-16be'
      else {
        try {
          return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' }
        } catch (e) {
          encoding = 'windows-1252'
        }
      }
    }
    if (encoding === 'windows-1252' || encoding === 'iso-8859-1') {
      const ext = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'
      const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
      let text = ''
      for (const n of input) text += n >= 128 && n < 160 ? ext[n - 128] : String.fromCharCode(n)
      return { text, encoding }
    }
    return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes), encoding }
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
  return { digits, norm, search, validDate, copyDate, copyDraft, decode, canDelete, deleteBookings }
})
