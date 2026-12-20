
/* ---- Zustand ----------------------------------------------------------- */
var S = { unternehmen: null, abschluesse: [], aktiv: null, view: 'start', erklaerungen: true,
          mandanten: [], aktiverMandant: 'standard',
          vorjahr: null, vorjahrLaedt: null };   /* Vorjahresvergleich (§ 265 Abs. 2 HGB), lazy geladen */

var BackupHandle = null;             /* gemerktes Datei-Handle der .obz-Sicherung */
var SitzungsPasswort = null;         /* optionales Backup-Passwort, nur im Sitzungsspeicher */

/* Loest einen Datei-Download im Browser aus. */
function ladeDatei(inhalt, name, mime) {
  var blob = new Blob([inhalt], { type: mime || 'application/octet-stream' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
}

/* ---- Formatierung ------------------------------------------------------ */
function geld(n) {
  n = Math.round((Number(n) || 0) * 100) / 100;
  return n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function journalGeld(betrag) {
  try { return geld(Berechnung.buchungsbetrag(betrag)); }
  catch { return 'Betrag prüfen'; }
}
function eingabeWert(n) {
  if (n == null || n === '' || Number(n) === 0) return '';
  return String(n).replace('.', ',');
}
function datumDe(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return '–';
  return DateUI.format(iso);
}
/* ISO-Zeitstempel als „TT.MM.JJJJ HH:MM". */
function zeitstempelDe(iso) {
  if (!iso) return '–';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return datumDe(String(iso).slice(0, 10));
  return datumDe(String(iso).slice(0, 10)) + ' ' +
    ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
}
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function setNested(obj, pfad, wert) {
  var t = pfad.split('.'), o = obj;
  for (var i = 0; i < t.length - 1; i++) { if (o[t[i]] == null) o[t[i]] = {}; o = o[t[i]]; }
  o[t[t.length - 1]] = wert;
}
function getNested(obj, pfad) {
  var t = pfad.split('.'), o = obj;
  for (var i = 0; i < t.length; i++) { if (o == null) return undefined; o = o[t[i]]; }
  return o;
}

/* ---- Dialog ------------------------------------------------------------ */
var dialogFokus;
function dialog(html) {
  if (document.getElementById('dialog').hidden) dialogFokus = document.activeElement;
  document.getElementById('app').inert = true;
  var box = document.getElementById('dialogBox');
  box.innerHTML = html;
  var titel = box.querySelector('h2,h3');
  box.setAttribute('aria-label', titel ? titel.textContent : 'OpenBilanz');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  document.getElementById('dialog').hidden = false;
  var fokus = box.querySelector('input, select, textarea, button');
  if (fokus) { try { fokus.focus(); } catch (e) {} }
}
function dialogZu() {
  document.getElementById('dialog').hidden = true;
  document.getElementById('app').inert = false;
  if (dialogFokus && dialogFokus.isConnected) dialogFokus.focus({preventScroll:true});
  dialogFokus = null;
}

/* ---- Barrierefreiheit (WCAG 2.1/2.2) ---------------------------------- */
/* Klickbare Nicht-Button-Elemente (Span-Buttons, Nav, Kacheln) per Tastatur
 * bedienbar machen: tabindex + role. Idempotent - nach jedem Rendern aufrufbar. */
function barrierefrei() {
  var els = document.querySelectorAll('span.btn, .nav-item, .nav-unter, .kachel, .zurueck');
  for (var i = 0; i < els.length; i++) {
    var el = els[i];
    if (el.tagName === 'BUTTON' || el.tagName === 'A') continue;
    if (!el.hasAttribute('tabindex')) el.tabIndex = 0;
    if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
  }
}
/* ---- Optionale Kurztour ------------------- */
function zeigeOnboarding(fertig) {
  var schritte = [
    {
      titel: 'Willkommen bei OpenBilanz',
      text: 'Selbstmach-Tool für die Buchhaltung einer GmbH — Eröffnungsbilanz, ' +
        'Jahresabschluss, E-Bilanz. Drei kurze Hinweise zur Bedienung, dann geht es los.'
    },
    {
      titel: '1. Direkteingabe oder Buchhaltung',
      text: 'Zwei Erfassungswege: <b>Direkteingabe</b> der Bilanzposten (gut für die ' +
        'Eröffnungsbilanz und feste Zahlen) oder die laufende <b>Buchhaltung</b> nach ' +
        'SKR04 mit automatischer Salden-Übernahme in Bilanz/GuV.'
    },
    {
      titel: '2. Festschreiben + Prüfkette',
      text: 'Buchungen lassen sich <b>festschreiben</b> (§ 146 AO) — danach unveränderlich, ' +
        'Korrektur nur per Stornobuchung. Die <b>Prüfkette</b> (SHA-256) hilft, ' +
        'nachträgliche Änderungen zu erkennen.'
    },
    {
      titel: '3. Befehlssuche Cmd/Ctrl+K',
      text: 'Mit <b>Cmd/Ctrl+K</b> öffnet sich jederzeit eine Befehlssuche: Reiter, ' +
        'SKR04-Konten und Glossarbegriffe direkt anspringen — schneller als die Navigation.'
    }
  ];
  var idx = 0;
  function rendere() {
    var s = schritte[idx];
    var letzter = idx === schritte.length - 1;
    dialog(
      '<h2 style="margin-top:0">' + esc(s.titel) + '</h2>' +
      '<div style="margin-bottom:12px">' + s.text + '</div>' +
      '<div style="display:flex;align-items:center;gap:8px;justify-content:flex-end">' +
      '<span class="bu-tag" style="margin-right:auto">' + (idx + 1) + ' / ' + schritte.length + '</span>' +
      (idx > 0 ? '<button class="btn" id="obZurueck">Zurück</button>' : '') +
      '<button class="btn btn-pri" id="obWeiter">' +
      (letzter ? 'Loslegen' : 'Weiter') + '</button>' +
      '<button class="btn" id="obSkip">Überspringen</button>' +
      '</div>'
    );
    document.getElementById('obWeiter').onclick = function () {
      if (letzter) {
        dialogZu();
        if (fertig) fertig();
      } else {
        idx++; rendere();
      }
    };
    var z = document.getElementById('obZurueck');
    if (z) z.onclick = function () { idx--; rendere(); };
    document.getElementById('obSkip').onclick = function () {
      dialogZu();
      if (fertig) fertig();
    };
  }
  rendere();
}

/* Einmalig: Mausrad in .zahl-Inputs erhöht/verringert den Betrag.
 * Default ±1, Shift ±10, Alt ±0,1, Ctrl/Meta ±100. */
function installMausrad() {
  document.addEventListener('wheel', function (e) {
    var el = e.target;
    if (!el || el.tagName !== 'INPUT' || !el.classList || !el.classList.contains('zahl')) return;
    if (document.activeElement !== el) return;  // nur im fokussierten Feld
    e.preventDefault();
    var schritt = 1;
    if (e.shiftKey) schritt = 10;
    if (e.altKey) schritt = 0.1;
    if (e.ctrlKey || e.metaKey) schritt = 100;
    var richtung = e.deltaY < 0 ? 1 : -1;
    var akt = Berechnung.num(el.value);
    var neu = akt + richtung * schritt;
    el.value = String(Math.round(neu * 100) / 100).replace('.', ',');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, { passive: false });
}

/* Einmalig: Enter/Leertaste aktiviert fokussierte Span-Buttons, Escape
 * schließt einen offenen Dialog, Cmd/Ctrl+K öffnet die Befehlssuche. */
function installTastatur() {
  document.addEventListener('keydown', function (e) {
    if (!document.getElementById('dialog').hidden && e.key !== 'Escape') return;
    if (speicherungLaeuft || mandantLaedt) return;
    if (e.key === 'Escape') {
      if (document.getElementById('sidebar').classList.contains('sichtbar')) { menue(false); return; }
      var dlg = document.getElementById('dialog');
      if (dlg && !dlg.hidden) {
        var zurueck = dlg.querySelector('#bearbeiten');
        if (zurueck) zurueck.click(); else dialogZu();
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      menue(false);
      oeffneCommandPalette();
      return;
    }
    /* Alt+1..9: schneller Mandanten-Wechsel (Welle 7). */
    if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(e.key)) {
      var liste = S.mandanten || [];
      var ziel = liste[parseInt(e.key, 10) - 1];
      if (ziel) { e.preventDefault(); mandantWechseln(ziel.id); }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
      var el = e.target, t = el && el.tagName;
      if (!el || !el.classList) return;
      if (t === 'BUTTON' || t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || t === 'A') return;
      if (el.classList.contains('btn') || el.classList.contains('nav-item') ||
          el.classList.contains('nav-unter') || el.classList.contains('kachel') ||
          el.classList.contains('zurueck')) {
        e.preventDefault();
        el.click();
      }
    }
  });
}

/* ---- Command-Palette (Cmd/Ctrl+K) ------------------------------------- */
/* Sammelt alle erreichbaren Aktionen (Reiter, Abschlüsse, Konten,
 * Glossar-Begriffe) als Eintrag-Liste und filtert per Fuzzy-Match. */
function commandPaletteEintraege() {
  var ein = [];
  function add(label, sub, aktion, kat) {
    ein.push({ label: label, sub: sub, kategorie: kat || '', aktion: aktion });
  }
  Navigation.eintraege(add);

  S.abschluesse.forEach(function (a) {
    if (S.aktiv && S.aktiv.id === a.id) return;
    var t = a.art === 'EROEFFNUNGSBILANZ' ? 'Eröffnungsbilanz öffnen' : 'Jahresabschluss öffnen';
    add(a.bezeichnung || a.stichtag || a.id, t,
        function () { oeffneAbschluss(a.id); },
        'Abschluss');
  });
  add('Neuer Abschluss', 'Eröffnungsbilanz oder Jahresabschluss anlegen',
      function () { dialogNeuerAbschluss(); }, 'Aktion');

  if (typeof SKR04 !== 'undefined') {
    SKR04.alleKonten().forEach(function (k) {
      if (!k || !k.nr) return;
      add(k.nr + ' ' + (k.name || ''), 'SKR04 · ' + (k.seite || ''),
          function () {
            setView('hilfe');
            var suche = document.getElementById('hilfeKontoSuche');
            suche.value = k.nr;
            suche.dispatchEvent(new Event('input'));
            suche.focus();
          }, 'Konto');
    });
  }
  if (typeof GLOSSAR !== 'undefined' && GLOSSAR.length) {
    GLOSSAR.forEach(function (b) {
      add(b.t, 'Glossar · ' + b.g, function () {
        setView('glossar');
        setTimeout(function () {
          var inp = document.getElementById('glossarSuche');
          if (inp) { inp.value = b.t; inp.dispatchEvent(new Event('input')); }
        }, 30);
      }, 'Glossar');
    });
  }
  return ein;
}

function oeffneCommandPalette() {
  var eintraege = commandPaletteEintraege();
  var aktiverIndex = 0;
  var lastTreffer = [];

  function renderListe(q) {
    lastTreffer = Palette.suche(eintraege, q, 40);
    aktiverIndex = 0;
    var lines = '';
    lastTreffer.forEach(function (e, i) {
      lines += '<div class="pal-item' + (i === 0 ? ' aktiv' : '') +
        '" data-idx="' + i + '">' +
        '<div class="pal-label">' + esc(e.label) + '</div>' +
        (e.sub ? '<div class="pal-sub">' + esc(e.sub) + '</div>' : '') +
        '</div>';
    });
    var meta = '<div class="pal-meta">' + lastTreffer.length + ' Treffer' +
      (eintraege.length > lastTreffer.length ? ' von ' + eintraege.length : '') + '</div>';
    document.getElementById('palErgebnisse').innerHTML = meta +
      '<div id="palListe" class="pal-liste">' + lines + '</div>';
    document.querySelectorAll('.pal-item').forEach(function (el, i) {
      el.onmouseenter = function () { setzeAktiv(i); };
      el.onclick = function () { aktiverIndex = i; waehleAktuellen(); };
    });
  }
  function setzeAktiv(i) {
    aktiverIndex = i;
    var items = document.querySelectorAll('.pal-item');
    items.forEach(function (el, k) {
      if (k === i) el.classList.add('aktiv'); else el.classList.remove('aktiv');
    });
    if (items[i]) items[i].scrollIntoView({ block: 'nearest' });
  }
  function waehleAktuellen() {
    var sel = lastTreffer[aktiverIndex];
    if (!sel) return;
    dialogZu();
    mitSpeichern(sel.aktion);
  }

  dialog(
    '<h2 style="margin-top:0">Befehlssuche</h2>' +
    '<div class="pal-hint">Pfeil &uarr;&darr; navigieren · Enter wählen · Esc schließt</div>' +
    '<input id="palQuery" type="search" placeholder="Tippe Reiter, Konto, Begriff …" ' +
    'autocomplete="off" spellcheck="false" />' +
    '<div id="palErgebnisse"></div>'
  );
  var inp = document.getElementById('palQuery');
  inp.oninput = function () { renderListe(inp.value); };
  inp.onkeydown = function (e) {
    if (e.key === 'Enter') { e.preventDefault(); waehleAktuellen(); }
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (lastTreffer.length) setzeAktiv((aktiverIndex + 1) % lastTreffer.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (lastTreffer.length) setzeAktiv((aktiverIndex - 1 + lastTreffer.length) % lastTreffer.length);
    }
  };
  renderListe('');
  inp.focus();
}

var mandantLaedt = false;
async function ladeMandantState(id, zielView) {
  if (mandantLaedt) return;
  mandantLaedt = true;
  var app = document.getElementById('app');
  app.inert = true;
  Store.setMandant(id);
  var st;
  try {
    st = await Store.ladeState();
  } catch (e) {
    Store.setMandant(S.aktiverMandant);
    renderNav();
    throw e;
  } finally {
    mandantLaedt = false;
    app.inert = false;
  }
  S.aktiv = S.vorjahr = S.vorjahrLaedt = null;
  S.unternehmen = st.unternehmen;
  S.abschluesse = st.abschluesse || [];
  S.mandanten = st.mandanten || [];
  S.aktiverMandant = st.aktiverMandant || id;
  setView(zielView || (S.unternehmen ? 'start' : 'stammdaten'));
}
function mandantWechseln(id) {
  if (Store.saving()) { renderNav(); hinweisToast('Speicherung läuft. Mandant danach wechseln.'); return; }
  if (!id || id === S.aktiverMandant) return;
  mitSpeichern(function () { ladeMandantState(id); });
}
function dialogNeuerMandant() {
  dialog('<h3>Neuer Mandant</h3>' +
    '<p class="karte-hint">Eine weitere Firma/Gesellschaft anlegen. Jeder Mandant hat ' +
    'eigene Stammdaten und Abschlüsse; gespeicherte Daten bleiben getrennt.</p>' +
    feldWrap('Name', 'z. B. Zweite GmbH', '<input id="nmName" autocomplete="off">') +
    '<div class="btn-reihe"><button class="btn btn-pri" id="nmOk">Anlegen</button>' +
    '<button class="btn" id="nmAb">Abbrechen</button></div>');
  document.getElementById('nmAb').onclick = dialogZu;
  document.getElementById('nmOk').onclick = function () {
    var name = (document.getElementById('nmName').value || '').trim();
    if (!name) return;
    dialogZu();
    Store.mandantAnlegen(name).then(function (r) {
      if (r && r.ok === false) { hinweisToast('Diesen Mandanten gibt es schon.'); return; }
      var neuId = (r && r.id) || name;
      ladeMandantState(neuId, 'stammdaten').then(function () {
        hinweisToast('Mandant „' + name + '" angelegt.');
      });
    });
  };
}
/* Fuehrt fn aus; sichert vorher stillschweigend, wenn der Editor offen ist. */
function mitSpeichern(fn) {
  if (speicherungLaeuft || mandantLaedt) return;
  if (S.view === 'stammdaten' && stammdatenGeaendert &&
      !confirm('Ungespeicherte Unternehmensdaten verwerfen?')) { renderNav(); return; }
  if (abschlussGeaendert && S.aktiv) speichereStill(fn);
  else fn();
}
var stammdatenGeaendert = false;
function setView(view) {
  menue(false);
  stammdatenGeaendert = false;
  S.view = view;
  SKR04.setEigene(S.unternehmen?.eigeneKonten, S.unternehmen?.kontenNamen);
  renderNav();
  var m = document.getElementById('main');
  document.body.scrollTo(0, 0);
  m.focus({preventScroll:true});
  Navigation.render(view, m);
  if (S.aktiv?.status === 'FESTGESTELLT' && Navigation.verfuegbar(S.aktiv).some(x => x.id === view && x.abschluss)) {
    m.insertAdjacentHTML('afterbegin', '<div class="box box-info no-print">Der Abschluss ist festgestellt und schreibgeschützt.</div>');
    m.querySelectorAll('[data-st],#ksBrutto,#ksDatum,#bwaKomSpeichern,#bwaKommentar,[data-werte-uebernehmen]').forEach(el => { el.disabled = true; });
  }
  saveNavigation();
  barrierefrei();
}
async function oeffneAbschluss(id, ziel) {
  var mandant = S.aktiverMandant;
  var a = await Store.ladeAbschluss(id);
  if (S.aktiverMandant !== mandant || Store.getMandant() !== mandant) return false;
  if (!a || a.fehler) { fehlerToast('Abschluss nicht gefunden.'); return false; }
  S.aktiv = a;
  setView(ziel || 'editor');
  return true;
}
function klasseName(k) {
  var K = Positionen.GROESSENKLASSEN.klassen;
  return (k && K[k] && K[k].name) || '–';
}

/* ===========================================================================
 * STAMMDATEN
 * ========================================================================= */
/* Felder der Unternehmensdaten, deren Änderungen protokolliert werden. */
var STAMM_FELDER = [
  ['name', 'Firmenname'], ['rechtsform', 'Rechtsform'], ['strasse', 'Straße'],
  ['plz', 'PLZ'], ['ort', 'Ort'], ['sitz', 'Sitz'], ['aufsichtsratsvorsitz', 'Aufsichtsratsvorsitz'], ['registergericht', 'Registergericht'],
  ['hrNummer', 'Handelsregisternummer'], ['finanzamt', 'Finanzamt'],
  ['steuernummer', 'Steuernummer'], ['wirtschaftsidnr', 'Wirtschafts-IdNr.'],
  ['gruendungsdatum', 'Gründungsdatum'], ['geschaeftsjahrTyp', 'Geschäftsjahr'],
  ['stammkapital', 'Stammkapital'], ['guvVerfahrenStandard', 'GuV-Verfahren'],
  ['gmbhTyp', 'Art der Tätigkeit'], ['versteuerungsart', 'USt-Versteuerungsart'],
  ['kleinunternehmer', 'Kleinunternehmer']
];
/* Vergleicht zwei Unternehmens-Stände und liefert lesbare Änderungstexte. */
function stammdatenDiff(alt, neu) {
  function wert(v) { return (v == null || v === '') ? '—' : String(v); }
  var aenderungen = [];
  STAMM_FELDER.forEach(function (f) {
    if (wert(alt[f[0]]) !== wert(neu[f[0]])) {
      aenderungen.push(f[1] + ': „' + wert(alt[f[0]]) + '" → „' + wert(neu[f[0]]) + '"');
    }
  });
  var ga = (alt.geschaeftsfuehrer || []).join(', ');
  var gb = (neu.geschaeftsfuehrer || []).join(', ');
  if (ga !== gb) aenderungen.push('Geschäftsführer: „' + wert(ga) + '" → „' + wert(gb) + '"');
  return aenderungen;
}
/* Nur die Daten des aktiven Mandanten entfernen. Der Mandantenindex bleibt erhalten. */
function mandantLeeren() {
  if (Store.leereMandant) return Store.leereMandant();
  // Selbst-Hosting: jeden Abschluss und die Unternehmensdatei einzeln entfernen
  var ids = (S.abschluesse || []).map(function (a) { return a.id; });
  return ids.reduce(function (kette, id) {
    return kette.then(function () { return Store.loescheAbschluss(id); });
  }, Promise.resolve()).then(function () {
    return Store.loescheUnternehmen ? Store.loescheUnternehmen() : null;
  });
}
function renderStammdaten(m) {
  var u = S.unternehmen || { rechtsform: 'GmbH', geschaeftsjahrTyp: 'kalenderjahr',
                             stammkapital: 25000, guvVerfahrenStandard: 'GKV' };
  function f(pfad, label, sub, typ, opt) {
    var v = getNested(u, pfad);
    if (pfad === 'kleinunternehmer' && typeof v === 'boolean') v = v ? 'ja' : 'nein';
    if (typ === 'select') {
      var os = opt.map(function (o) {
        return '<option value="' + o[0] + '"' + (v === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('');
      return feldWrap(label, sub, '<select data-u="' + pfad + '">' + os + '</select>');
    }
    return feldWrap(label, sub, '<input data-u="' + pfad + '" type="' + (typ || 'text') +
      '" value="' + esc(v == null ? '' : v) + '">');
  }
  var html = '';
  html += '<div class="kopf"><h1>Unternehmensdaten</h1>' +
          '<p>Stammdaten deiner GmbH. Sie erscheinen auf allen Bilanzen, im Anhang und ' +
          'in der E-Bilanz.</p></div>';
  html += '<div class="karte"><h2>Firma</h2><div class="gitter g2">';
  html += f('name', 'Firmenname', 'vollständig lt. Handelsregister');
  html += f('rechtsform', 'Rechtsform', '', 'select',
            [['GmbH', 'GmbH'], ['UG', 'UG (haftungsbeschränkt)'], ['gGmbH', 'gemeinnützige GmbH']]);
  html += f('strasse', 'Straße und Hausnummer');
  html += '<div class="gitter g2" style="gap:13px">' +
          f('plz', 'PLZ') + f('ort', 'Ort') + '</div>';
  html += f('sitz', 'Satzungssitz', 'laut Handelsregister, auch bei gleicher Geschäftsanschrift');
  html += f('aufsichtsratsvorsitz', 'Aufsichtsratsvorsitz', 'Vor- und Nachname, falls vorhanden');
  html += f('registergericht', 'Registergericht', 'z. B. Amtsgericht Berlin (Charlottenburg)');
  html += f('hrNummer', 'Handelsregisternummer', 'z. B. HRB 123456');
  html += '</div></div>';

  html += '<div class="karte"><h2>Finanzamt &amp; Steuer</h2><div class="gitter g2">';
  html += f('finanzamt', 'Zuständiges Finanzamt');
  html += f('steuernummer', 'Steuernummer', '13-stellig, für die E-Bilanz');
  html += f('wirtschaftsidnr', 'Wirtschafts-Identifikationsnummer', 'sofern vorhanden, mit Unterscheidungsmerkmal');
  html += '</div></div>';

  html += '<div class="karte"><h2>Gründung &amp; Geschäftsjahr</h2><div class="gitter g2">';
  html += f('gruendungsdatum', 'Gründungsdatum', 'Tag des Notarvertrags / Beginn', 'date');
  html += f('geschaeftsjahrTyp', 'Geschäftsjahr', '', 'select',
            [['kalenderjahr', 'Kalenderjahr (01.01.–31.12.)'], ['abweichend', 'abweichendes Geschäftsjahr']]);
  html += f('stammkapital', 'Stammkapital (EUR)', 'Mindestens 25.000 EUR bei der GmbH', 'number');
  html += f('guvVerfahrenStandard', 'GuV-Verfahren (Standard)', '', 'select',
            [['GKV', 'Gesamtkostenverfahren'], ['UKV', 'Umsatzkostenverfahren']]);
  html += f('gmbhTyp', 'Art der Tätigkeit', 'beeinflusst Hinweise und Steuer', 'select',
            [['operativ', 'operativ tätige GmbH'],
             ['immobilien', 'Immobilien-GmbH (eigener Grundbesitz)'],
             ['trading', 'Trading-/Wertpapier-GmbH'],
             ['hybrid', 'Hybrid (operativ + Kapitalanlage)'],
             ['vermögensverwaltend', 'vermögensverwaltend (Beteiligungen allgemein)']]);
  html += f('versteuerungsart', 'USt-Versteuerungsart',
            'Soll = Regelfall; Ist auf Antrag (§ 20 UStG, Vorjahresumsatz ≤ 800.000 €)', 'select',
            [['soll', 'Soll-Versteuerung (nach vereinbarten Entgelten)'],
             ['ist', 'Ist-Versteuerung (nach vereinnahmten Entgelten)']]);
  html += f('kleinunternehmer', 'Kleinunternehmer § 19 UStG',
            'ohne USt-Ausweis, ab 2025 gelten 25.000 € im Gründungsjahr, danach 25.000 € Vorjahr / 100.000 € laufend', 'select',
            [['nein', 'nein — Regelbesteuerung'],
             ['ja', 'ja — Kleinunternehmerregelung']]);
  html += '</div></div>';

  html += '<div class="karte"><h2>Geschäftsführung</h2>' +
          '<div class="karte-hint">Namen der Geschäftsführer, durch Komma getrennt.</div>' +
          feldWrap('Geschäftsführer', '', '<input data-u="geschaeftsfuehrerText" value="' +
            esc((u.geschaeftsfuehrer || []).join(', ')) + '">') + '</div>';

  var prot = u.aenderungsprotokoll || [];
  if (prot.length) {
    html += '<div class="karte"><h2>Änderungsprotokoll</h2>' +
      '<div class="karte-hint">Protokollierte Änderungen an den Unternehmensdaten ' +
      '(neueste zuerst). Buchungen sind separat über die GoBD-Festschreibung gesichert.' +
      '</div><table class="liste"><thead><tr><th>Zeitpunkt</th><th>Änderung</th>' +
      '</tr></thead><tbody>';
    prot.slice().reverse().forEach(function (e) {
      html += '<tr><td class="mono">' + esc(zeitstempelDe(e.zeit)) + '</td><td>' +
        (e.aenderungen || []).map(esc).join('<br>') + '</td></tr>';
    });
    html += '</tbody></table></div>';
  }

  html += '<div class="btn-reihe"><button class="btn btn-pri" id="stammSpeichern">' +
          'Stammdaten speichern</button></div>';

  if (S.unternehmen) {
    var loeschAktiv = !!S.unternehmen.loeschenAktiv;
    html += '<div class="karte"><h2>Löschfunktionen</h2>' +
      '<label class="checkz"><input type="checkbox" id="loeschToggle"' +
      (loeschAktiv ? ' checked' : '') + '>' +
      '<span>Löschen von Abschlüssen erlauben &ndash; blendet einen ' +
      '&bdquo;löschen&ldquo;-Schalter bei löschbaren Abschlüssen ein. ' +
      'Verbundene und festgestellte Abschlüsse bleiben erhalten.</span></label>';
    var geschuetzt = Store.connectedCompany() || S.abschluesse.some(a => a.status === 'FESTGESTELLT');
    if (loeschAktiv && !geschuetzt) {
      html += '<div class="box box-warn" style="margin-top:12px"><b>Mandant ' +
        'zurücksetzen</b>Löscht die Unternehmensdaten und alle Abschlüsse dieses Mandanten ' +
        'unwiderruflich und stellt den leeren Anfangszustand her &ndash; etwa, um ' +
        'geladene Beispieldaten wieder zu entfernen.</div>' +
        '<div class="btn-reihe"><button class="btn btn-gefahr" id="datenReset">' +
        'Daten dieses Mandanten löschen</button></div>';
    }
    html += '</div>';
  }
  m.innerHTML = html;

  m.querySelectorAll('[data-u]').forEach(function (el) {
    el.oninput = function () { stammdatenGeaendert = true; };
  });
  var loeschToggle = m.querySelector('#loeschToggle');
  if (loeschToggle) loeschToggle.onchange = function () {
    if (stammdatenGeaendert) {
      loeschToggle.checked = !loeschToggle.checked;
      hinweisToast('Bitte speichere zuerst deine Änderungen.'); return;
    }
    var neu = Object.assign({}, S.unternehmen, {loeschenAktiv: loeschToggle.checked});
    loeschToggle.disabled = true;
    Store.speichereUnternehmen(neu).then(function (g) {
      if (!loeschToggle.isConnected) return;
      S.unternehmen = g;
      renderStammdaten(m);
    }).catch(function (e) {
      loeschToggle.disabled = false;
      loeschToggle.checked = !loeschToggle.checked;
      fehlerToast(e);
    });
  };
  var datenReset = m.querySelector('#datenReset');
  if (datenReset) datenReset.onclick = function () {
    if (!confirm('Unternehmensdaten und alle Abschlüsse von „' + S.unternehmen.name +
      '“ unwiderruflich löschen? Andere Mandanten bleiben erhalten.')) return;
    var app = document.getElementById('app');
    app.inert = mandantLaedt = true;
    mandantLeeren().then(function () {
      S.unternehmen = null; S.abschluesse = []; S.aktiv = null;
      hinweisToast('Daten dieses Mandanten gelöscht.');
      return boot();
    }).catch(fehlerToast).finally(function () { app.inert = mandantLaedt = false; });
  };

  m.querySelector('#stammSpeichern').onclick = function () {
    var neu = JSON.parse(JSON.stringify(u));
    m.querySelectorAll('[data-u]').forEach(function (el) {
      var p = el.dataset.u;
      if (p === 'geschaeftsfuehrerText') {
        neu.geschaeftsfuehrer = el.value.split(',').map(function (x) { return x.trim(); })
          .filter(Boolean);
      } else if (el.type === 'number') {
        setNested(neu, p, Berechnung.num(el.value));
      } else {
        setNested(neu, p, el.value);
      }
    });
    neu.name = neu.name.trim();
    if (!neu.name) { alert('Bitte den Firmennamen eingeben.'); return; }
    var aenderungen = S.unternehmen ? stammdatenDiff(u, neu) : ['Unternehmensdaten angelegt'];
    if (aenderungen.length) {
      neu.aenderungsprotokoll = neu.aenderungsprotokoll || [];
      neu.aenderungsprotokoll.push({ zeit: new Date().toISOString(), aenderungen: aenderungen });
    }
    var speichern = m.querySelector('#stammSpeichern');
    speichern.disabled = true;
    Store.speichereUnternehmen(neu).then(function (gespeichert) {
      if (!speichern.isConnected) return;
      S.unternehmen = u = gespeichert;
      S.mandanten = S.mandanten.length ? S.mandanten : [{id: S.aktiverMandant, name: gespeichert.name}];
      stammdatenGeaendert = false;
      renderNav();
      hinweisToast('Stammdaten gespeichert.');
      if (!S.abschluesse.length) dialogNeuerAbschluss('EROEFFNUNGSBILANZ');
      else setView('start');
    }).finally(function () { speichern.disabled = false; });
  };
}
function feldWrap(label, sub, inner) {
  return '<label class="feld"><span class="lbl">' + label +
         (sub ? ' <span class="sub">&ndash; ' + sub + '</span>' : '') + '</span>' + inner + '</label>';
}
/* Kontexthilfe: Begriff mit Glossar-Erklärung als Tooltip (natives title-
 * Attribut, auch von Screenreadern vorgelesen). Findet die Erklärung im
 * GLOSSAR; ohne Treffer wird der Begriff unverändert ausgegeben. */
function gtip(begriff, anzeige) {
  var txt = anzeige || begriff, bl = String(begriff).toLowerCase(), treffer = null;
  for (var i = 0; i < GLOSSAR.length; i++) {
    if (GLOSSAR[i].t.toLowerCase().indexOf(bl) >= 0) { treffer = GLOSSAR[i]; break; }
  }
  return treffer
    ? '<abbr class="gtip" title="' + esc(treffer.e) + '">' + esc(txt) + '</abbr>'
    : esc(txt);
}
function hinweisToast(t) {
  var d = document.createElement('div');
  d.setAttribute('role', 'status');
  d.textContent = t;
  d.style.cssText = 'position:fixed;bottom:22px;left:50%;transform:translateX(-50%);' +
    'background:#152634;color:#fff;padding:10px 18px;border-radius:7px;z-index:99;font-size:13px';
  document.body.appendChild(d);
  setTimeout(function () { d.remove(); }, 2600);
}

/* ===========================================================================
 * NEUER ABSCHLUSS (Dialog)
 * ========================================================================= */
function dialogNeuerAbschluss(vorgabeArt) {
  if (!S.unternehmen) {
    if (S.view !== 'stammdaten') setView('stammdaten');
    hinweisToast('Bitte speichere zuerst die Unternehmensdaten.');
    return;
  }
  var u = S.unternehmen;
  var jahr = new Date().getFullYear();
  var html = '<h3>Neuen Abschluss anlegen</h3>' +
    '<p class="karte-hint">Wähle die Art des Abschlusses.</p>' +
    '<div class="gitter" style="gap:11px">' +
    feldWrap('Art', '', '<select id="naArt">' +
      '<option value="EROEFFNUNGSBILANZ">Eröffnungsbilanz (zur Gründung)</option>' +
      '<option value="JAHRESABSCHLUSS">Jahresabschluss (Bilanz + GuV)</option></select>') +
    '<div id="naFelder"></div>' +
    '</div>' +
    '<div class="btn-reihe" style="margin-top:16px">' +
    '<button class="btn btn-pri" id="naOk">Anlegen</button>' +
    '<button class="btn" id="naAbbruch">Abbrechen</button></div>';
  dialog(html);
  var artSel = document.getElementById('naArt');
  if (vorgabeArt) artSel.value = vorgabeArt;

  function felder() {
    var art = artSel.value;
    var box = document.getElementById('naFelder');
    if (art === 'EROEFFNUNGSBILANZ') {
      box.innerHTML = feldWrap('Stichtag (Gründungsdatum)', '', '<input type="date" id="naStichtag" value="' +
        esc(u.gruendungsdatum || '') + '">');
    } else {
      box.innerHTML =
        feldWrap('Geschäftsjahr', '', '<input type="number" id="naJahr" value="' + jahr + '">') +
        '<div class="karte-hint" style="margin-top:6px">Bei Kalenderjahr: 01.01.–31.12. ' +
        'des angegebenen Jahres. Der Bilanzstichtag ist der 31.12.</div>';
    }
  }
  felder();
  artSel.onchange = felder;
  document.getElementById('naAbbruch').onclick = dialogZu;
  document.getElementById('naOk').onclick = function () {
    var art = artSel.value;
    var a = neuerAbschluss(art);
    if (art === 'EROEFFNUNGSBILANZ') {
      a.stichtag = document.getElementById('naStichtag').value || u.gruendungsdatum;
      if (!a.stichtag) { alert('Bitte gib einen Stichtag ein.'); return; }
      a.bezeichnung = 'Eröffnungsbilanz ' + datumDe(a.stichtag);
    } else {
      var j = Number(document.getElementById('naJahr').value);
      if (!Number.isInteger(j) || j < 1000 || j > 9999) { alert('Bitte gib ein vierstelliges Jahr ein.'); return; }
      a.gjVon = j + '-01-01';
      a.gjBis = j + '-12-31';
      a.stichtag = j + '-12-31';
      a.bezeichnung = 'Jahresabschluss ' + j;
      var vj = S.abschluesse.filter(function (x) { return x.stichtag < a.stichtag; })
        .sort(function (x, y) { return y.stichtag.localeCompare(x.stichtag); })[0];
      if (vj) {
        a.vorjahrId = vj.id;
        // Folgt der Jahresabschluss direkt einer unterjährigen Eröffnungsbilanz,
        // ist sein erstes Geschäftsjahr ein Rumpfwirtschaftsjahr: Beginn =
        // Gründungstag (Stichtag der Eröffnungsbilanz), nicht der 01.01.
        if (vj.art === 'EROEFFNUNGSBILANZ' &&
            parseInt(String(vj.stichtag).slice(0, 4), 10) === j &&
            String(vj.stichtag) > j + '-01-01') {
          a.gjVon = vj.stichtag;
          a.bezeichnung = 'Jahresabschluss ' + j + ' (Rumpfgeschäftsjahr)';
        }
      }
    }
    if (S.abschluesse.some(function (x) { return x.art === art && x.stichtag === a.stichtag; }) &&
        !confirm('Für diesen Stichtag gibt es bereits einen solchen Abschluss. Weiteren anlegen?')) return;
    var knopf = document.getElementById('naOk');
    knopf.disabled = true;
    Store.speichereAbschluss(a).then(function (gesp) {
      if (gesp.mandantId !== Store.getMandant()) return;
      dialogZu();
      S.abschluesse.push(Journal.kurzinfo(gesp));
      S.abschluesse.sort(function (a,b) { return String(a.stichtag || '').localeCompare(b.stichtag || ''); });
      S.aktiv = gesp;
      assiSchritt = 0;
      setView(art === 'EROEFFNUNGSBILANZ' ? 'assistent' : 'editor');
    }).catch(function (e) { knopf.disabled = false; fehlerToast(e); });
  };
}
function neuerAbschluss(art) {
  var u = S.unternehmen || {};
  var sk = Number(u.stammkapital) || (u.rechtsform === 'UG' ? 0 : 25000);
  return {
    id: 'A-' + Date.now(),
    art: art,
    bezeichnung: '',
    stichtag: '',
    gjVon: '', gjBis: '',
    groessenklasse: 'KLEINST',
    groessenklasseAuto: art === 'JAHRESABSCHLUSS',
    guvVerfahren: u.guvVerfahrenStandard || 'GKV',
    erfassungsmodus: 'DIREKT',
    kapital: { gezeichnet: sk, eingezahlt: art === 'EROEFFNUNGSBILANZ' && u.rechtsform !== 'UG' ? sk / 2 : sk,
               eingefordertOffen: 0 },
    werte: { aktiva: {}, passiva: {}, guv: {} },
    merkmale: { bilanzsumme: 0, umsatz: 0, arbeitnehmer: 0 },
    anhang: { methoden: STANDARD_METHODEN, arbeitnehmer: 0, restlaufzeit5: '',
              haftungsverhaeltnisse: 'Es bestehen keine Haftungsverhältnisse im Sinne des § 251 HGB.',
              organkredite: 'Es wurden keine Vorschüsse oder Kredite an Mitglieder der ' +
                'Geschäftsführung gewährt (§ 285 Nr. 9 Buchst. c HGB).',
              ergebnisverwendung: '', sonstiges: '' },
    buchungen: [],
    notizen: '',
    status: 'ENTWURF'
  };
}
var STANDARD_METHODEN =
  'Die Bilanzierung und Bewertung erfolgt nach den Vorschriften des HGB unter ' +
  'Beachtung der Grundsätze ordnungsmäßiger Buchführung. Vermögensgegenstände ' +
  'des Anlagevermögens werden zu Anschaffungs- oder Herstellungskosten, vermindert ' +
  'um planmäßige Abschreibungen, angesetzt. Forderungen sind zum Nennwert ' +
  'angesetzt. Verbindlichkeiten sind zum Erfüllungsbetrag passiviert.';


/* ===========================================================================
 * ERFASSUNGS-ASSISTENT  -  geführte Eröffnungsbilanz in kleinen Schritten
 * ---------------------------------------------------------------------------
 * Führt Schritt für Schritt durch Kapital, Aktiva und Passiva einer Eröffnungs-
 * bilanz statt eines großen Formulars. Schreibt direkt in S.aktiv (kapital /
 * werte.aktiva / werte.passiva); zum klassischen Formular ist jederzeit ein
 * Wechsel möglich.
 * ========================================================================= */
var assiSchritt = 0;
var ASSI_SCHRITTE = [
  { titel: 'Stammkapital',
    text: 'Die tatsächlichen Einzahlungen eintragen. Bei einer GmbH-Bargründung vor Anmeldung mindestens ein Viertel jedes Geschäftsanteils und insgesamt mindestens 12.500 € einzahlen (§ 7 GmbHG). Bei UG-Gründung das gesamte Stammkapital in Geld einzahlen (§ 5a GmbHG).',
    felder: [
      { bereich: 'kapital', key: 'gezeichnet',
        label: 'Stammkapital (gezeichnetes Kapital, EUR)', sub: 'Nennbetrag laut Vertrag' },
      { bereich: 'kapital', key: 'eingezahlt',
        label: 'davon bereits eingezahlt (EUR)', sub: 'auf das Geschäftskonto geflossen' },
      { bereich: 'kapital', key: 'eingefordertOffen',
        label: 'eingefordert, aber noch nicht eingezahlt (EUR)', sub: 'meist 0' }
    ]},
  { titel: 'Was besitzt die GmbH? (Aktiva)',
    text: 'Die Vermögenswerte zum Stichtag der Eröffnungsbilanz. Felder, die nicht ' +
      'zutreffen, einfach leer lassen.',
    felder: [
      { bereich: 'aktiva', key: 'B.IV', label: 'Bankguthaben und Kasse (EUR)',
        sub: 'Bilanzposten B.IV' },
      { bereich: 'aktiva', key: 'A.II', label: 'Sachanlagen (EUR)',
        sub: 'Maschinen, Ausstattung, Gebäude — A.II' },
      { bereich: 'aktiva', key: 'A.III', label: 'Finanzanlagen (EUR)',
        sub: 'Beteiligungen, Wertpapiere — A.III' },
      { bereich: 'aktiva', key: 'B.II', label: 'Forderungen (EUR)',
        sub: 'noch offene Forderungen — B.II' },
      { bereich: 'aktiva', key: 'B.I', label: 'Vorräte (EUR)',
        sub: 'Waren, Roh- und Hilfsstoffe — B.I' }
    ]},
  { titel: 'Schulden und Rücklagen (Passiva)',
    text: 'Verbindlichkeiten und Rückstellungen zum Stichtag. Das gezeichnete Kapital ' +
      'aus Schritt 1 wird automatisch ergänzt.',
    felder: [
      { bereich: 'passiva', key: 'P.C', label: 'Verbindlichkeiten (EUR)',
        sub: 'Bankdarlehen, offene Rechnungen — P.C' },
      { bereich: 'passiva', key: 'P.B', label: 'Rückstellungen (EUR)',
        sub: 'ungewisse Verbindlichkeiten — P.B' },
      { bereich: 'passiva', key: 'P.A.II', label: 'Kapitalrücklage (EUR)',
        sub: 'Aufgeld über dem Nennbetrag — P.A.II' }
    ]},
  { titel: 'Prüfen und fertigstellen',
    text: 'Stimmt die Bilanz? Aktiva und Passiva müssen gleich hoch sein. Bei einer ' +
      'Differenz die vorherigen Schritte prüfen.', uebersicht: true }
];
function assiWert(a, f) {
  if (f.bereich === 'kapital') return (a.kapital || {})[f.key];
  return ((a.werte || {})[f.bereich] || {})[f.key];
}
function assiSetz(a, f, v) {
  if (f.bereich === 'kapital') { a.kapital = a.kapital || {}; a.kapital[f.key] = v; }
  else {
    a.werte = a.werte || {};
    a.werte[f.bereich] = a.werte[f.bereich] || {};
    a.werte[f.bereich][f.key] = v;
  }
}
function renderAssistent(m) {
  var a = S.aktiv;
  if (!a || a.status === 'FESTGESTELLT' || a.art !== 'EROEFFNUNGSBILANZ') { setView(a ? 'editor' : 'start'); return; }
  if (assiSchritt < 0) assiSchritt = 0;
  if (assiSchritt >= ASSI_SCHRITTE.length) assiSchritt = ASSI_SCHRITTE.length - 1;
  var s = ASSI_SCHRITTE[assiSchritt], n = ASSI_SCHRITTE.length;
  var html = '<div class="kopf"><h1>Geführte Erfassung &ndash; Eröffnungsbilanz</h1>' +
    '<p>Schritt ' + (assiSchritt + 1) + ' von ' + n + '. Die Angaben werden bei jedem ' +
    'Schritt gespeichert.</p></div>';
  html += '<div class="btn-reihe no-print" style="margin-bottom:8px">' +
    '<button class="btn btn-sm" data-assi-formular>Zum klassischen Formular wechseln' +
    '</button></div>';
  html += '<div class="karte"><h2>' + esc(s.titel) + '</h2>' +
    '<div class="karte-hint" style="margin-bottom:10px">' + s.text + '</div>';
  if (s.uebersicht) {
    var pr = Berechnung.pruefe({ ...a, rechtsform:S.unternehmen?.rechtsform }), r = pr.berechnung;
    html += '<div class="status-zeile"><span>Summe Aktiva</span><span class="mono">' +
      geld(r.bilanz.summeAktiva) + ' EUR</span></div>' +
      '<div class="status-zeile"><span>Summe Passiva</span><span class="mono">' +
      geld(r.bilanz.summePassiva) + ' EUR</span></div>' +
      '<div class="status-zeile"><span>Differenz</span><span class="mono">' +
      geld(r.bilanz.differenz) + ' EUR</span></div>';
    html += r.bilanz.ausgeglichen
      ? '<div class="status-ampel ampel-gut">✓ Die Bilanz ist ausgeglichen</div>'
      : '<div class="status-ampel ampel-fehler">✕ Aktiva und Passiva stimmen noch nicht ' +
        'überein — mit „Zurück" die Werte prüfen.</div>';
    pr.meldungen.forEach(function (mld) {
      html += '<div class="meldung m-' + mld.stufe + '">' + esc(mld.text) + '</div>';
    });
  } else {
    html += '<div class="gitter g2">';
    s.felder.forEach(function (f, i) {
      html += feldWrap(f.label, f.sub, '<input class="zahl" type="text" inputmode="decimal" ' +
        'data-assi-feld="' + i + '" value="' + eingabeWert(assiWert(a, f)) + '">');
    });
    html += '</div>';
  }
  html += '<div class="btn-reihe" style="margin-top:14px">';
  if (assiSchritt > 0) html += '<button class="btn" data-assi-zurueck>Zurück</button>';
  if (assiSchritt < n - 1) html += '<button class="btn btn-pri" data-assi-weiter>Weiter</button>';
  else html += '<button class="btn btn-pri" data-assi-fertig>Fertigstellen</button>';
  html += '</div></div>';
  m.innerHTML = html;

  m.querySelectorAll('[data-assi-feld]').forEach(function (el) {
    el.addEventListener('input', function () {
      assiSetz(a, s.felder[parseInt(el.dataset.assiFeld, 10)], Berechnung.num(el.value));
    });
  });
  function weiter(delta, fertig) {
    speichereStill(function () {
      if (fertig) { hinweisToast('Eröffnungsbilanz erfasst.'); setView('editor'); return; }
      assiSchritt += delta;
      renderAssistent(m);
    });
  }
  var z = m.querySelector('[data-assi-zurueck]');
  if (z) z.onclick = function () { weiter(-1); };
  var w = m.querySelector('[data-assi-weiter]');
  if (w) w.onclick = function () { weiter(1); };
  var fert = m.querySelector('[data-assi-fertig]');
  if (fert) fert.onclick = function () { weiter(0, true); };
  var fmod = m.querySelector('[data-assi-formular]');
  if (fmod) fmod.onclick = function () {
    speichereStill(function () { setView('editor'); });
  };
}

var speicherungLaeuft = false, abschlussGeaendert = false;
// Nur für noch nicht bestätigte Buchungen. Der Bezug bleibt beim erneuten
// Speichern erhalten und wird nie in die Jahresakte oder eine Rettungsdatei kopiert.
var offeneVorlagen = new WeakMap();
async function speichereStill(beiErfolg) {
  if (speicherungLaeuft || mandantLaedt) return;
  var a = S.aktiv;
  if (!a || a.mandantId && a.mandantId !== Store.getMandant()) {
    throw new Error('Abschluss und aktiver Mandant stimmen nicht überein.');
  }
  if (a.status === 'FESTGESTELLT') {
    fehlerToast(new Error('Der Abschluss ist festgestellt und schreibgeschützt.'));
    return;
  }
  var app = document.getElementById('app');
  speicherungLaeuft = abschlussGeaendert = true;
  app.inert = true;
  var g;
  try {
    var pending = offeneVorlagen.get(a);
    var uses = pending && (a.buchungen || []).filter(b => pending.has(b.id))
      .map(b => ({ entry: b.id, ...pending.get(b.id) }));
    g = await Store.speichereAbschluss(a, uses);
    if (!g || g.id !== a.id || g.fehler) throw new Error('Speicherung nicht bestätigt.');
    if (uses && uses.length) S.unternehmen = (await Store.ladeState()).unternehmen;
    offeneVorlagen.delete(a);
    abschlussGeaendert = false;
  } catch (e) {
    // Dieselbe Änderung erneut speichern, ohne die auslösende Buchung zu wiederholen.
    dialog('<h3>Abschluss nicht gespeichert</h3><p role="alert">' + esc((e && e.message) || e || 'Speicherfehler') +
      '</p><p>Die Änderungen sind nur im Arbeitsspeicher. Eine JSON-Kopie enthält diesen Abschluss im Klartext.</p>' +
      '<div class="btn-reihe"><button class="btn btn-pri" id="erneut">Erneut speichern</button>' +
      '<button class="btn" id="retten">Stand als JSON sichern</button>' +
      '<button class="btn" id="neuLaden">Gespeicherten Stand laden</button><button class="btn" id="bearbeiten">Zurück zur Bearbeitung</button></div>');
    document.getElementById('retten').onclick = function () {
      ladeDatei(JSON.stringify(a, null, 2), 'OpenBilanz-Rettung.json', 'application/json');
    };
    document.getElementById('erneut').onclick = function () { dialogZu(); speichereStill(beiErfolg); };
    document.getElementById('neuLaden').onclick = async function(){
      if(!confirm('Nicht gespeicherte Änderungen verwerfen und den gespeicherten Stand öffnen?'))return;
      var box = document.getElementById('dialog');
      box.inert = true;
      try {
        var stand = await Store.neuLaden(a.id);
        if (signal.aborted) return;
        if (!stand || stand.id !== a.id) {
          alert('Der Abschluss ist nicht mehr verfügbar. Bitte die Jahresakten neu öffnen.');
          abschlussGeaendert = false;
          dialogZu();
          leave();
          return;
        }
        var st = await Store.ladeState();
        S.unternehmen = st.unternehmen;
        S.abschluesse = st.abschluesse;
        S.mandanten = st.mandanten;
        S.vorjahr = S.vorjahrLaedt = null;
        S.aktiv = stand;
        abschlussGeaendert = false;
        document.getElementById('ungespeichert').hidden = true;
        dialogZu();
        setView(S.view);
        aktualisiereBackup();
      } catch (error) {
        box.querySelector('[role=alert]').textContent = 'Laden fehlgeschlagen. Die lokale Änderung ist noch vorhanden. ' + error.message;
      } finally {
        box.inert = false;
      }
    };
    document.getElementById('bearbeiten').onclick = function () { dialogZu(); setView(S.view); };
    return;
  } finally {
    speicherungLaeuft = false;
    app.inert = !document.getElementById('dialog').hidden;
    document.getElementById('ungespeichert').hidden = !abschlussGeaendert;
  }
  // Bestehende Handler halten eine Referenz auf a.
  a.geaendertAm = g.geaendertAm;
  S.abschluesse = S.abschluesse.map(function (x) { return x.id === a.id ? Journal.kurzinfo(a) : x; });
  renderNav();
  if (beiErfolg) beiErfolg();
}

function statusZeile(l, v) {
  return '<div class="status-zeile"><span>' + l + '</span><span class="mono">' + v + '</span></div>';
}
function fehlerToast(e) {
  if (e && e.name === 'AbortError') return;
  var d = document.createElement('div');
  d.setAttribute('role', 'alert');
  d.textContent = (e && e.message) || String(e || 'Fehler');
  d.style.cssText = 'position:fixed;bottom:22px;left:50%;transform:translateX(-50%);' +
    'background:#a4262c;color:#fff;padding:10px 18px;border-radius:7px;z-index:99;' +
    'font-size:13px;max-width:80%';
  document.body.appendChild(d);
  setTimeout(function () { d.remove(); }, 4500);
}
document.getElementById('ungespeichert').onclick = function () { speichereStill(); };
function merkeAenderung(e) {
  if (e.target.matches('[data-pfad],[data-pos],[data-st],[data-assi-feld],#ksBrutto,#ksDatum')) {
    abschlussGeaendert = true;
  }
}
document.getElementById('main').addEventListener('input', merkeAenderung, true);
document.getElementById('main').addEventListener('change', merkeAenderung, true);
