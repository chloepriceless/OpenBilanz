/* One policy for optional booking receipt metadata. Never mutate stored bookings. */
;(function (root, factory) {
  const api = factory()
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.ReceiptFields = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'
  function options(o = {}) {
    o = o || {}
    const receiptNumber = o.receiptNumber !== false
    return { receiptNumber, receiptPosition: receiptNumber && o.receiptPosition !== false }
  }
  function fromFeatures(f = {}) {
    return options({ receiptNumber: f['receipt-number'], receiptPosition: f['receipt-position'] })
  }
  function label(o) {
    const f = options(o)
    return f.receiptNumber ? (f.receiptPosition ? 'Belegnr. / Pos.' : 'Belegnr.') : ''
  }
  function value(b, o) {
    const f = options(o)
    return f.receiptNumber
      ? String(b.belegnummer || '') +
          (f.receiptPosition && b.belegposition ? ' / ' + b.belegposition : '')
      : ''
  }
  function project(b, o) {
    const f = options(o),
      out = { ...b }
    if (!f.receiptNumber) delete out.belegnummer
    if (!f.receiptPosition) delete out.belegposition
    return out
  }
  return { options, fromFeatures, label, value, project }
})
