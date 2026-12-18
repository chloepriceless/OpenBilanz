/* Deutsche Anzeige von Kalenderdaten; interne Werte bleiben ISO (YYYY-MM-DD). */
;(function (root, factory) {
  var api = factory()
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.DateUI = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'
  var formats = Object.freeze(['dd.MM.yyyy', 'yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy', 'dd-MM-yyyy'])
  var currentFormat = formats[0]
  function configure(pattern) {
    if (!formats.includes(pattern)) throw Error('Ungültiges Datumsformat: ' + pattern)
    currentFormat = pattern
  }
  function format(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''))
    if (!m) return String(iso || '')
    var parts = { yyyy: m[1], MM: m[2], dd: m[3] }
    return currentFormat.replace(/yyyy|MM|dd/g, function (t) {
      return parts[t]
    })
  }
  function placeholder() {
    return currentFormat.replace(/yyyy|MM|dd/g, function (t) {
      return { yyyy: 'JJJJ', MM: 'MM', dd: 'TT' }[t]
    })
  }
  /* null = ungültig, '' = absichtlich leer. Kein Date-Parsing mit Zeitzone. */
  function parse(text) {
    text = String(text || '').trim()
    if (!text) return ''
    var tokens = currentFormat.match(/yyyy|MM|dd/g)
    var pattern = currentFormat.replace(/[.]/g, '\\.').replace(/yyyy|MM|dd/g, function (t) {
      return t === 'yyyy' ? '(\\d{4})' : '(\\d{1,2})'
    })
    var m = new RegExp('^' + pattern + '$').exec(text)
    if (!m) return null
    var parts = {}
    tokens.forEach(function (t, i) {
      parts[t] = m[i + 1]
    })
    var d = +parts.dd,
      mo = +parts.MM,
      y = +parts.yyyy
    var days = [
      31,
      y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28,
      31,
      30,
      31,
      30,
      31,
      31,
      30,
      31,
      30,
      31,
    ]
    if (!y || mo < 1 || mo > 12 || d < 1 || d > days[mo - 1]) return null
    return parts.yyyy + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0')
  }
  var nextId = 0
  function enhance(native) {
    if (native.dataset.deDateEnhanced) return
    native.dataset.deDateEnhanced = 'true'
    var doc = native.ownerDocument,
      win = doc.defaultView
    var wrap = doc.createElement('span'),
      field = doc.createElement('input'),
      button = doc.createElement('button')
    wrap.className = 'de-date'
    field.type = 'text'
    field.className = 'de-date-text'
    field.placeholder = placeholder()
    field.autocomplete = 'off'
    field.spellcheck = false
    field.lang = 'de-DE'
    field.id = native.id ? native.id + '-de' : 'de-date-' + ++nextId
    field.readOnly = native.readOnly
    field.disabled = native.disabled
    var wasFocused = native.getRootNode().activeElement === native
    var label = native.closest('label')
    if (label) {
      label.htmlFor = field.id
    } else
      field.setAttribute(
        'aria-label',
        native.getAttribute('aria-label') || 'Datum (' + placeholder() + ')'
      )
    button.type = 'button'
    button.className = 'de-date-picker'
    button.textContent = '▦'
    button.title = 'Kalender öffnen'
    button.setAttribute('aria-label', 'Kalender öffnen')
    button.disabled = native.disabled || native.readOnly
    native.before(wrap)
    wrap.append(field, button, native)
    native.classList.add('de-date-native')
    native.tabIndex = -1
    native.setAttribute('aria-hidden', 'true')
    var value = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')
    var originalFocus = native.focus.bind(native),
      originalSelect = native.select.bind(native)
    var syncing = false,
      lastChange = native.value
    function validText() {
      var iso = parse(field.value),
        min = native.min,
        max = native.max
      if (iso === null || (iso && ((min && iso < min) || (max && iso > max)))) return null
      if (!iso && native.required) return null
      return iso
    }
    function validity(ok) {
      field.setCustomValidity(
        ok ? '' : 'Bitte ein gültiges Datum im Format ' + placeholder() + ' eingeben.'
      )
      if (ok) field.removeAttribute('aria-invalid')
      else field.setAttribute('aria-invalid', 'true')
    }
    function sync() {
      field.value = format(value.get.call(native))
      validity(true)
    }
    function emit(type) {
      native.dispatchEvent(new win.Event(type, { bubbles: true }))
    }
    function commit(normalize, change) {
      var iso = validText()
      validity(iso !== null)
      if (iso === null) return false
      var before = native.value
      syncing = true
      try {
        value.set.call(native, iso)
        if (normalize) field.value = format(iso)
        if (before !== iso) emit('input')
        if (change && lastChange !== iso) {
          lastChange = iso
          emit('change')
        }
      } finally {
        syncing = false
      }
      return true
    }
    // Alte ID, data-Attribute, ISO-Wert und Event-Handler bleiben erhalten.
    Object.defineProperty(native, 'value', {
      configurable: true,
      get: function () {
        return value.get.call(this)
      },
      set: function (v) {
        value.set.call(this, v)
        if (!syncing) {
          lastChange = value.get.call(this)
          sync()
        }
      },
    })
    native.focus = function (opts) {
      field.focus(opts)
    }
    native.select = function () {
      field.select()
    }
    native.addEventListener('input', function () {
      if (!syncing) sync()
    })
    native.addEventListener('change', function () {
      if (!syncing) {
        lastChange = native.value
        sync()
      }
    })
    field.addEventListener('input', function () {
      // Nur vollständige gültige Eingaben weiterreichen; kein Zwischenwert.
      if (field.value.trim()) commit(false, false)
      else validity(true)
    })
    field.addEventListener('blur', function () {
      commit(true, true)
    })
    field.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        sync()
      }
      if (e.key === 'Enter' && !commit(true, true)) {
        e.preventDefault()
        e.stopPropagation()
        field.reportValidity()
        return
      }
      if (e.key === 'Enter' || e.key === 'Escape') {
        var forwarded = new win.KeyboardEvent('keydown', {
          key: e.key,
          code: e.code,
          shiftKey: e.shiftKey,
          ctrlKey: e.ctrlKey,
          altKey: e.altKey,
          metaKey: e.metaKey,
          bubbles: true,
          cancelable: true,
        })
        e.stopPropagation()
        if (!native.dispatchEvent(forwarded)) e.preventDefault()
      }
    })
    button.addEventListener('click', function (e) {
      e.preventDefault()
      try {
        native.showPicker()
      } catch (_) {
        // Fallback für Browser ohne showPicker(): nativen Kalender zugänglich machen.
        wrap.classList.add('de-date-fallback')
        native.removeAttribute('aria-hidden')
        native.tabIndex = 0
        native.focus = originalFocus
        native.select = originalSelect
        originalFocus()
      }
    })
    sync()
    if (wasFocused) field.focus()
  }
  function install(doc, signal) {
    function scan() {
      doc.querySelectorAll('input[type="date"]:not([data-de-date-enhanced])').forEach(enhance)
    }
    scan()
    // OB rendert Formulare und Dialoge regelmäßig neu über innerHTML.
    const observer = new MutationObserver(function (records) {
      if (
        records.some(function (r) {
          return r.addedNodes.length
        })
      )
        scan()
    })
    observer.observe(doc.body, { childList: true, subtree: true })
    signal.addEventListener('abort', () => observer.disconnect(), { once: true })
    // Fehlerhafte manuelle Eingaben dürfen nicht unbemerkt mit dem vorherigen
    // ISO-Wert gespeichert werden. Kalender und Korrektur bleiben erreichbar.
    doc.addEventListener(
      'click',
      function (e) {
        var target =
          e.target.closest && e.target.closest('button, [data-z], [data-v], .nav-item, .nav-unter, a')
        if (!target || target.closest('.de-date')) return
        var invalid = Array.from(doc.querySelectorAll('.de-date-text[aria-invalid="true"]')).find(
          function (el) {
            return el.getClientRects().length && !el.disabled && !el.readOnly
          }
        )
        if (invalid) {
          e.preventDefault()
          e.stopImmediatePropagation()
          invalid.focus()
          invalid.reportValidity()
        }
      },
      { capture: true, signal }
    )
  }
  return { formats: formats, configure: configure, format: format, parse: parse, install: install }
})
