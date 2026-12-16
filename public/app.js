/* ===========================================================================
 * app.js  -  Oberfläche der OpenBilanz
 * ========================================================================= */
'use strict';

/* ---- Zustand ----------------------------------------------------------- */
var S = { unternehmen: null, abschluesse: [], aktiv: null, view: 'start', erklaerungen: true,
          mandanten: [], aktiverMandant: 'standard',
          vorjahr: null, vorjahrLaedt: null };   /* Vorjahresvergleich (§ 265 Abs. 2 HGB), lazy geladen */

/* ---- Persistenz -------------------------------------------------------- */
window.OPENBILANZ_MODE = (function () {
  var m = document.querySelector('meta[name="openbilanz-mode"]');
  return (m && m.content) || 'website';
})();
var Store;   /* Website: IndexedDB - Selbst-Hosting: Node-API */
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
function eingabeWert(n) {
  if (n == null || n === '' || Number(n) === 0) return '';
  return String(n).replace('.', ',');
}
function datumDe(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return '–';
  var t = String(iso).split('-');
  return t.length === 3 ? t[2] + '.' + t[1] + '.' + t[0] : iso;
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

/* ---- Start ------------------------------------------------------------- */
function boot() {
  // Sichtbare Versionsanzeige in der Seitenleiste (Deploy-Verifikation).
  var vEl = document.getElementById('appVersion');
  if (vEl && typeof Version !== 'undefined') {
    vEl.textContent = 'v' + Version.app + ' (' + Version.commit + ')';
  }
  var laden = Store.ladeState().then(function (st) {
    // Sicherungen können nur benannte Mandanten enthalten. Die Auswahl im
    // Menü muss dann zum tatsächlich geladenen Datenbestand passen.
    if (!st.unternehmen && !(st.abschluesse || []).length && st.mandanten && st.mandanten.length &&
        !st.mandanten.some(function (m) { return m.id === Store.getMandant(); })) {
      Store.setMandant(st.mandanten[0].id);
      return Store.ladeState();
    }
    return st;
  }).then(function (st) {
    S.aktiv = S.vorjahr = S.vorjahrLaedt = null;
    abschlussGeaendert = false;
    document.getElementById('ungespeichert').hidden = true;
    S.unternehmen = st.unternehmen;
    S.abschluesse = st.abschluesse || [];
    S.mandanten = st.mandanten || [];
    S.aktiverMandant = st.aktiverMandant || (Store.getMandant ? Store.getMandant() : 'standard');
    renderNav();
    initBackupUI();
    if (!Store.beispiel && pruefeDemoLink()) return;          // Deep-Link ?demo öffnet das Demo-Portal
    setView('start');
    pruefeMigrationHinweis();   // Welle 7: nach v1->v2-IDB-Migration einmalig Backup empfehlen
  }).catch(function (e) {
    // Startfehler (z.B. IndexedDB nicht öffenbar / Schema-Blockade) sichtbar machen
    // statt mit leerer Seite stehenzubleiben.
    fehlerToast('Daten konnten beim Start nicht geladen werden: ' + ((e && e.message) || e));
    document.getElementById('main').innerHTML = '<section class="karte" role="alert">' +
      '<h1>Daten konnten nicht geladen werden</h1><p>Prüfe den Speicherzugriff und versuche es erneut.</p>' +
      '<button class="btn" id="nochmal">Erneut laden</button></section>';
    document.getElementById('nochmal').onclick = function () { location.reload(); };
  });
  if (!Store.beispiel && Store.modus === 'website' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  ladeRechtlicheLinks();
  return laden;
}

/* Deep-Link-Einstieg fürs Demo-Portal: Wird die App mit ?demo geöffnet (über
 * den Demo-Portal-Button der Website), holt sie den Beispiel-Datensatz als
 * .obz-Sicherung vom Server und importiert ihn still in den Browser - so, als
 * hätte der Nutzer ein Backup eingespielt. Liegen bereits Daten vor, wird
 * NICHTS überschrieben. Gibt true zurück, wenn der Parameter greift. */
function pruefeDemoLink() {
  var hatDemo = false;
  try { hatDemo = new URLSearchParams(location.search).has('demo'); }
  catch (e) { hatDemo = false; }
  if (!hatDemo) return false;
  // Parameter aus der Adresszeile entfernen - ein Reload soll nicht erneut laden.
  if (window.history && history.replaceState) {
    history.replaceState({}, '', location.pathname);
  }
  // Nur im Website-Modus: stiller Import in die Browser-Datenbank.
  if (!Store.schreibeSnapshot) { setView('start'); return true; }
  if (S.unternehmen || S.abschluesse.length || S.mandanten.length) {
    setView('start');
    hinweisToast('Es liegen bereits Daten vor — die Demo wurde nicht geladen.');
    return true;
  }
  fetch('/demo/lindgruen.obz')
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
    .then(function (buf) { return OBZ.entpacken(buf, function () { return ''; }); })
    .then(function (snapshot) { return Store.schreibeSnapshot(snapshot); })
    .then(function () { hinweisToast('Demo-Daten geladen.'); boot(); })
    .catch(function () {
      hinweisToast('Demo-Daten konnten nicht geladen werden.');
      setView('start');
    });
  return true;
}

/* Optionale Rechts-Links (Impressum/Datenschutz/Haftungsausschluss) in der
 * Seitenleiste. Nur für ÖFFENTLICH gehostete Instanzen gedacht: Der Betreiber
 * legt eine rechtliche-links.json neben die App. Fehlt die Datei — wie im
 * Repo und in der lokalen Variante — erscheinen keine Links (die lokale
 * Nutzung begründet keine Impressumspflicht). Vorlage: rechtliche-links.beispiel.json */
function ladeRechtlicheLinks() {
  var ziel = document.getElementById('rechtlicheLinks');
  if (!ziel || typeof fetch !== 'function') return;
  fetch('rechtliche-links.json').then(function (r) {
    return r.ok ? r.json() : null;
  }).then(function (cfg) {
    var links = cfg && cfg.links;
    if (!links || !links.length) return;
    ziel.className = 'sidebar-foot-legal';
    ziel.innerHTML = links.map(function (l) {
      // Die Hosting-Vorlage verwendet Pfade ab der Domainwurzel.
      var url = String(l.url || '').trim();
      if (!/^https?:\/\//i.test(url)) {
        if (!/^\/[a-z0-9_-]/i.test(url)) return '';
      }
      return '<a href="' + esc(url) + '" target="_blank" rel="noopener">' +
        esc(l.text || '') + '</a>';
    }).join('<span aria-hidden="true"> &middot; </span>');
  }).catch(function () {});
}

/* ---- Mandanten-Wechsel/-Anlegen (Welle 7) ---------------------------- */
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
/* Welle 7 (W3): Nach der einmaligen IDB-v1->v2-Migration (Einbahn, kein Auto-
 * Backup im Browser) EINMALIG zum Backup-Export raten. Das Flag wird in
 * store-idb.js onupgradeneeded gesetzt und hier nach Anzeige geloescht. */
function pruefeMigrationHinweis() {
  if (!Store.getMeta) return;                      /* nur Website-Modus (IndexedDB) */
  Store.getMeta('mandantenMigrationHinweis').then(function (flag) {
    if (!flag) return;
    Store.setMeta('mandantenMigrationHinweis', null);   /* nur einmal zeigen */
    dialog('<h3>Daten aktualisiert</h3>' +
      '<p>OpenBilanz unterstützt jetzt mehrere Mandanten. Deine vorhandenen Daten wurden ' +
      'automatisch dem Mandanten &bdquo;Standard&ldquo; zugeordnet &ndash; es geht nichts ' +
      'verloren.</p>' +
      '<div class="box box-warn"><b>Empfehlung</b>Diese Aktualisierung der Browser-Datenbank ' +
      'lässt sich technisch nicht rückgängig machen. Exportiere zur Sicherheit jetzt ' +
      'einmal ein Backup (.obz).</div>' +
      '<div class="btn-reihe"><button class="btn btn-pri" id="mhExport">Backup exportieren</button>' +
      '<button class="btn" id="mhSpaeter">Später</button></div>');
    var ex = document.getElementById('mhExport'), sp = document.getElementById('mhSpaeter');
    if (sp) sp.onclick = dialogZu;
    if (ex) ex.onclick = function () { dialogZu(); exportiereBackup(); };
  }, function () {});
}
var stammdatenGeaendert = false;
function setView(view) {
  menue(false);
  stammdatenGeaendert = false;
  S.view = view;
  SKR04.setEigene((S.unternehmen && S.unternehmen.eigeneKonten) || []);
  renderNav();
  var m = document.getElementById('main');
  window.scrollTo(0, 0);
  m.focus({preventScroll:true});
  Navigation.render(view, m);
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
  ['plz', 'PLZ'], ['ort', 'Ort'], ['registergericht', 'Registergericht'],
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
  html += f('registergericht', 'Registergericht', 'z. B. Amtsgericht Berlin (Charlottenburg)');
  html += f('hrNummer', 'Handelsregisternummer', 'z. B. HRB 123456');
  html += '</div></div>';

  html += '<div class="karte"><h2>Finanzamt &amp; Steuer</h2><div class="gitter g2">';
  html += f('finanzamt', 'Zuständiges Finanzamt');
  html += f('steuernummer', 'Steuernummer', '13-stellig, für die E-Bilanz');
  html += f('wirtschaftsidnr', 'Wirtschafts-Identifikationsnummer', 'sofern vorhanden');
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
            'ohne USt-Ausweis; Umsatzgrenze 25.000 € (Vorjahr) / 100.000 € (laufend)', 'select',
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
      '&bdquo;löschen&ldquo;-Schalter an jedem Abschluss sowie das Zurücksetzen ' +
      'dieses Mandanten ein. Standardmäßig aus, damit nichts versehentlich gelöscht ' +
      'wird.</span></label>';
    if (loeschAktiv) {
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
      nachSpeichern();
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
    }).finally(function () { app.inert = mandantLaedt = false; });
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
      nachSpeichern();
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
      nachSpeichern();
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
  var sk = Number(u.stammkapital) || 25000;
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
    kapital: { gezeichnet: sk, eingezahlt: art === 'EROEFFNUNGSBILANZ' ? sk / 2 : sk,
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
  { titel: 'Kapital der GmbH',
    text: 'Das Stammkapital laut Gesellschaftsvertrag und wie viel davon schon ' +
      'eingezahlt ist. Mindeststammkapital der GmbH: 25.000 €, davon mindestens ' +
      '12.500 € vor der Handelsregister-Anmeldung eingezahlt.',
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
  if (!a || a.art !== 'EROEFFNUNGSBILANZ') { setView(a ? 'editor' : 'start'); return; }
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
    var pr = Berechnung.pruefe(a), r = pr.berechnung;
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
async function speichereStill(beiErfolg) {
  if (speicherungLaeuft || mandantLaedt) return;
  var a = S.aktiv;
  if (!a || a.mandantId && a.mandantId !== Store.getMandant()) {
    throw new Error('Abschluss und aktiver Mandant stimmen nicht überein.');
  }
  var app = document.getElementById('app');
  speicherungLaeuft = abschlussGeaendert = true;
  app.inert = true;
  var g;
  try {
    g = await Store.speichereAbschluss(a);
    if (!g || g.id !== a.id || g.fehler) throw new Error('Speicherung nicht bestätigt.');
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
      try {
        var stand=await Store.ladeAbschluss(a.id);
        if(!stand||stand.id!==a.id)throw Error('Kein gespeicherter Stand verfügbar.');
        S.aktiv=stand;abschlussGeaendert=false;document.getElementById('ungespeichert').hidden=true;
        dialogZu();setView(S.view);
      } catch(error){fehlerToast(error);}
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
  nachSpeichern().catch(fehlerToast);
  if (beiErfolg) beiErfolg();
}

function statusZeile(l, v) {
  return '<div class="status-zeile"><span>' + l + '</span><span class="mono">' + v + '</span></div>';
}

/* ===========================================================================
 * STEUERN  (Körperschaft-, Gewerbesteuer, Soli - auch für vv-GmbH)
 * ========================================================================= */
function renderSteuer(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>';
  html += '<div class="kopf"><h1>Steuern &ndash; ' + esc(a.bezeichnung) + '</h1>' +
    '<p>Überschlägige Berechnung von ' + gtip('Körperschaftsteuer', 'Körperschaft-') +
    ' und ' + gtip('Gewerbesteuer') + ' &ndash; mit den Besonderheiten der ' +
    'vermögensverwaltenden GmbH (' + gtip('§ 8b KStG') + ', § 9 GewStG). Fachbegriffe ' +
    'mit gepunkteter Linie zeigen beim Überfahren eine Kurzerklärung; das vollständige ' +
    'Glossar steht im gleichnamigen Reiter.</p></div>';
  if (a.art !== 'JAHRESABSCHLUSS') {
    html += '<div class="box box-info">Die Steuerberechnung steht beim ' +
      'Jahresabschluss zur Verfügung &ndash; sie baut auf der GuV auf.</div>';
    m.innerHTML = html;
    m.querySelector('[data-z]').onclick = function () { setView('editor'); };
    return;
  }
  html += '<div class="box box-warn"><b>Orientierungsrechnung</b>Eine überschlägige ' +
    'Schätzung, keine verbindliche Steuerberechnung. Hinzurechnungen und Kürzungen ' +
    'nach §§ 8/9 GewStG sind nur teilweise abgebildet. Im Zweifel Steuerberater ' +
    'hinzuziehen.</div>';

  a.steuer = a.steuer || {};
  function sf(pfad, label, sub, typ) {
    var v = getNested(a, 'steuer.' + pfad);
    if (typ === 'check') {
      return '<label class="checkz"><input type="checkbox" data-st="' + pfad + '"' +
        (v ? ' checked' : '') + '><span>' + label +
        (sub ? ' <span class="sub">&ndash; ' + sub + '</span>' : '') + '</span></label>';
    }
    /* typ 'leer0': leer (nicht erfasst) und 0 sind fachlich verschieden ->
     * eine erfasste 0 anzeigen, leer als null speichern. */
    var anzeige = (typ === 'leer0' && v != null && v !== '' && Number(v) === 0) ? '0' : eingabeWert(v);
    return feldWrap(label, sub, '<input class="zahl" type="text" inputmode="decimal" ' +
      'data-st="' + pfad + '"' + (typ === 'leer0' ? ' data-leer0="1"' : '') +
      ' value="' + anzeige + '">');
  }
  html += '<div class="karte"><h2>Angaben</h2><div class="gitter g2">';
  html += sf('hebesatz', 'Gewerbesteuer-Hebesatz (%)', 'Ihrer Gemeinde, z. B. 400');
  html += sf('nichtAbziehbareAufwendungen', 'Nicht abziehbare Betriebsausgaben (EUR)',
    'z. B. 30 % Bewirtung, Geschenke');
  html += sf('beteiligungsertraege', 'Beteiligungserträge / Dividenden (EUR)', '§ 8b KStG');
  html += sf('veraeusserungsgewinne', 'Veräußerungsgewinne aus Anteilen (EUR)',
    '§ 8b Abs. 2 KStG');
  html += sf('auslQuellensteuer', 'Anrechenbare ausländische Quellensteuer (EUR)',
    'auf ausländische Dividenden, § 26 KStG');
  html += sf('immobilienertrag', 'Begünstigter Grundstücksertrag (EUR)',
    'bei erweiterter Kürzung');
  html += sf('gezahlteGrundsteuer', 'Im Geschäftsjahr gezahlte Grundsteuer (EUR)',
    'einfache Kürzung § 9 Nr. 1 Satz 1 GewStG');
  html += '</div><div class="gitter" style="margin-top:12px">';
  html += sf('beteiligungUnter10', 'Streubesitz: Beteiligung unter 10 %',
    'Dividende voll körperschaftsteuerpflichtig (§ 8b Abs. 4 KStG)', 'check');
  html += sf('beteiligungUnter15', 'Beteiligung unter 15 %',
    'Dividende gewerbesteuerpflichtig (§ 8 Nr. 5 GewStG)', 'check');
  html += sf('erweiterteKuerzung', 'Erweiterte Grundstücks-Kürzung beantragt',
    'nur eigener Grundbesitz (§ 9 Nr. 1 Satz 2 GewStG)', 'check');
  html += sf('finanzunternehmen', 'Anteile im Handelsbestand (§ 8b Abs. 7 KStG)',
    'Trading-GmbH / Finanzunternehmen — keine 95-%-Freistellung', 'check');
  html += '</div></div>';
  html += '<div class="karte"><h2>Weitere Sonderfälle</h2>' +
    '<div class="karte-hint">Verlustvortrag, verdeckte Gewinnausschüttung und ' +
    'gewerbesteuerliche Hinzurechnungen. Leer lassen, wenn nicht zutreffend.</div>' +
    '<div class="gitter g2">';
  html += sf('verlustvortrag', 'Verlustvortrag aus Vorjahren (EUR)',
    'körperschaftsteuerlich (§ 10d EStG), mit Mindestbesteuerung');
  html += sf('verlustvortragGewSt', 'Gewerbeverlust aus Vorjahren (EUR)',
    '§ 10a GewStG — eigener Topf; leer = Wert wie KSt-Vortrag, 0 = kein Gewerbeverlust',
    'leer0');
  html += sf('vga', 'Verdeckte Gewinnausschüttung (EUR)', '§ 8 Abs. 3 KStG');
  html += sf('zinsaufwand', 'Entgelte für Schulden / Zinsaufwand (EUR)',
    '§ 8 Nr. 1a GewStG — zu 100 %');
  html += sf('mietenBeweglich', 'Mieten/Pachten bewegliche WG (EUR)',
    '§ 8 Nr. 1d GewStG — zu 20 %');
  html += sf('mietenUnbeweglich', 'Mieten/Pachten unbewegliche WG (EUR)',
    '§ 8 Nr. 1e GewStG — zu 50 %');
  html += sf('lizenzen', 'Lizenz-/Konzessionsentgelte (EUR)',
    '§ 8 Nr. 1f GewStG — zu 25 %');
  html += '</div><div class="gitter" style="margin-top:12px">';
  html += sf('anteilseignerwechsel', 'Anteilseignerwechsel über 50 % im Zeitraum',
    'nicht genutzter Verlustvortrag kann untergehen (§ 8c KStG)', 'check');
  html += '</div></div>';
  html += '<div id="steuerErgebnis"></div>';

  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () {
    speichereStill(function () { setView('editor'); });
  };
  m.querySelectorAll('[data-st]').forEach(function (el) {
    var ev = el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(ev, function () {
      var wert = el.type === 'checkbox' ? el.checked
        : (el.dataset.leer0 && !el.value.trim()) ? null
        : (el.classList.contains('zahl') ? Berechnung.num(el.value) : el.value);
      setNested(a, 'steuer.' + el.dataset.st, wert);
      steuerErgebnis(a);
    });
  });
  steuerErgebnis(a);
}
function steuerErgebnis(a) {
  var guv = Berechnung.rechneGuv(a);
  var s = Steuer.berechne(a, guv);
  function tab(titel, schritte) {
    var h = '<div class="karte"><h2>' + titel + '</h2><table class="pos-tab">';
    schritte.forEach(function (z) { h += steuerZeile(z); });
    return h + '</table></div>';
  }
  var h = gmbhTypHinweis(a);
  h += tab('Körperschaftsteuer', s.kst.schritte);
  h += tab('Gewerbesteuer', s.gewst.schritte);
  h += '<div class="karte"><h2>Gesamtbelastung</h2><table class="pos-tab">' +
    steuerZeile({ text: 'Körperschaftsteuer + Solidaritätszuschlag',
      betrag: Berechnung.cent(s.kst.betrag + s.kst.soli) }) +
    steuerZeile({ text: 'Gewerbesteuer', betrag: s.gewst.betrag }) +
    (s.kst.auslQuellensteuer > 0 ? steuerZeile({ text: '- anrechenbare ausländische ' +
      'Quellensteuer (§ 26 KStG)', betrag: -s.kst.auslQuellensteuer }) : '') +
    steuerZeile({ text: 'Steuerbelastung gesamt', betrag: s.gesamtsteuer, summe: true }) +
    steuerZeile({ text: 'Ergebnis nach Steuern', betrag: s.ergebnisNachSteuern, summe: true }) +
    '</table><div class="karte-hint" style="margin-top:8px">Durchschnittliche ' +
    'Steuerbelastung: ' + geld(s.durchschnittsbelastung) + ' % des Ergebnisses vor ' +
    'Steuern.</div></div>';
  (s.hinweise || []).forEach(function (hw) {
    h += '<div class="box box-warn">' + esc(hw) + '</div>';
  });
  document.getElementById('steuerErgebnis').innerHTML = h;
}
/* Typ-spezifische steuerliche Hinweise je GmbH-Untertyp (Immobilien / Trading
 * / Hybrid). Erscheint oben in der Steuer-Auswertung und reagiert live auf die
 * Eingaben (insb. die erweiterte Grundstückskürzung). */
function gmbhTypHinweis(a) {
  var typ = (S.unternehmen && S.unternehmen.gmbhTyp) || '';
  var st = a.steuer || {};
  var info = {
    immobilien: '<b>Immobilien-GmbH</b>Verwaltet die GmbH ausschließlich eigenen ' +
      'Grundbesitz, stellt die erweiterte Grundstückskürzung (§ 9 Nr. 1 Satz 2 ' +
      'GewStG) den Grundstücksertrag praktisch vollständig von der Gewerbesteuer frei.',
    operativ: '<b>Operative GmbH</b>Normaler Gewerbebetrieb: Körperschaft- und ' +
      'Gewerbesteuer auf den Gewinn. Die § 8b-KStG- und § 9-GewStG-Angaben unten ' +
      'sind nur relevant, wenn die GmbH auch Beteiligungen oder eigenen Grundbesitz hält.',
    trading: '<b>Trading-/Wertpapier-GmbH</b>Die 95-%-Freistellung von Dividenden ' +
      'und Veräußerungsgewinnen aus Anteilen (§ 8b KStG) ist nicht an ' +
      'Ausschließlichkeit gebunden. <b>Achtung § 8b Abs. 7 KStG:</b> Werden die ' +
      'Anteile im Handelsbestand gehalten (typische Trading-/Daytrading-GmbH), ' +
      'entfällt die Freistellung — die Gewinne sind dann voll steuerpflichtig.',
    hybrid: '<b>Hybride GmbH</b>§ 8b KStG wirkt auf den Kapitalanlageteil unabhängig ' +
      'von der operativen Tätigkeit. Die erweiterte Grundstückskürzung dagegen ' +
      'entfällt, sobald eine operative Tätigkeit hinzukommt.',
    'vermögensverwaltend': '<b>Vermögensverwaltende GmbH</b>Beteiligungserträge und ' +
      'Veräußerungsgewinne sind nach § 8b KStG zu 95 % steuerfrei — die Streubesitz' +
      'grenzen (< 10 % / < 15 %) beachten.'
  };
  var h = '';
  if (info[typ]) h += '<div class="box box-info">' + info[typ] + '</div>';
  if (st.erweiterteKuerzung && typ && typ !== 'immobilien') {
    h += '<div class="box box-warn"><b>Erweiterte Kürzung gefährdet</b>Die erweiterte ' +
      'Grundstückskürzung setzt <b>ausschließlich</b> die Verwaltung eigenen ' +
      'Grundbesitzes voraus. Bei einer GmbH mit operativer oder sonstiger Tätigkeit ' +
      'entfällt sie <b>vollständig</b> (§ 9 Nr. 1 Satz 2 GewStG) — die Berechnung ' +
      'unten wäre dann zu niedrig angesetzt. Erweiterte Kürzung nur für die reine ' +
      'Immobilien-GmbH ansetzen.</div>';
  } else if (st.erweiterteKuerzung && !typ) {
    h += '<div class="box box-info">Die erweiterte Grundstückskürzung setzt ' +
      'ausschließlich eigenen Grundbesitz voraus. Art der Tätigkeit in den ' +
      'Unternehmensdaten setzen, damit dieser Punkt geprüft werden kann.</div>';
  }
  var anteile = Berechnung.num(st.beteiligungsertraege) > 0 ||
                Berechnung.num(st.veraeusserungsgewinne) > 0;
  if ((typ === 'trading' || typ === 'hybrid') && anteile && !st.finanzunternehmen) {
    h += '<div class="box box-warn"><b>§ 8b Abs. 7 KStG prüfen</b>Bei einer ' +
      'Trading-GmbH mit Anteilen im <b>Handelsbestand</b> sind Dividenden und ' +
      'Veräußerungsgewinne voll steuerpflichtig — die 95-%-Freistellung entfällt. ' +
      'Trifft das zu, unten „Anteile im Handelsbestand" ankreuzen.</div>';
  }
  if (st.finanzunternehmen) {
    h += '<div class="box box-info">§ 8b Abs. 7 KStG aktiv: Dividenden und ' +
      'Veräußerungsgewinne werden voll steuerpflichtig gerechnet — ohne die ' +
      '95-%-Freistellung.</div>';
  }
  return h;
}
function steuerZeile(z) {
  return '<tr class="' + (z.summe ? 'zeile-summe' : 'zeile-R') + '">' +
    '<td class="p-lbl">' + esc(z.text) + '</td>' +
    '<td class="p-wert"><span class="wert-ro">' + geld(z.betrag) + '</span></td></tr>';
}

/* ===========================================================================
 * BUCHHALTUNG (Modus 2) - Buchungsjournal nach SKR04
 * ========================================================================= */
/* DATEV-Buchungsstapel-Export (EXTF): siehe Datev.erzeuge in shared/datev.js. */
/* ===========================================================================
 * UMSATZSTEUER-VORANMELDUNG (UStVA)
 * ---------------------------------------------------------------------------
 * Bereitet die UStVA-Kennzahlen aus den SKR04-USt-Konten eines Zeitraums auf.
 * Eine Aufbereitung, kein ELSTER-Versand.
 * ========================================================================= */
/* Die UStVA-Kennzahlen-Berechnung liegt in public/shared/ustva.js (testbar). */
function renderUstva(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  if (a.art !== 'JAHRESABSCHLUSS') { setView('editor'); return; }
  a.buchungen = a.buchungen || [];
  var jahr = String(a.gjBis || a.stichtag || '').slice(0, 4) ||
             String(new Date().getFullYear());
  var von0 = a.gjVon || (jahr + '-01-01');
  var bis0 = a.gjBis || a.stichtag || (jahr + '-12-31');
  var vart = (S.unternehmen && S.unternehmen.versteuerungsart) === 'ist' ? 'ist' : 'soll';
  var klein = (S.unternehmen && S.unternehmen.kleinunternehmer) === 'ja';
  var vartText = vart === 'ist'
    ? 'Ist-Versteuerung (§ 20 UStG) — die Umsatzsteuer entsteht mit dem ' +
      'Zahlungseingang; Erlöse zum Zahlungsdatum buchen. Über Forderungen gebuchte ' +
      'Rechnungen sperren die Aufbereitung des Zeitraums.'
    : 'Soll-Versteuerung (§ 13 UStG, Regelfall) — die Umsatzsteuer entsteht mit ' +
      'der Rechnungsstellung; Erlöse zum Rechnungsdatum buchen.';

  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>' +
    '<div class="kopf"><h1>Umsatzsteuer-Voranmeldung &ndash; ' + esc(a.bezeichnung) +
    '</h1><p>Bereitet die UStVA-Kennzahlen aus den Buchungen auf. Für eine ' +
    'monatliche Voranmeldung den Zeitraum auf den Monat einstellen.</p></div>';
  html += '<div class="box box-info"><b>Aufbereitung, kein Versand</b>Die ' +
    'Voranmeldung wird über ELSTER übermittelt. Hier werden die Kennzahlen aus den ' +
    'SKR04-Konten ermittelt: Erlöse mit festem Steuersatz laut Kontenrahmen (z. B. ' +
    '4400/4000, Erlösschmälerungen 4720/4736, Sachbezüge 4947/4948, Privatnutzung ' +
    '4640/4645 → Kz 81; 4300 u. a. → Kz 86), Vorsteuer 1400/1401/1406 (Kz 66), ' +
    'Einfuhrumsatzsteuer 1433 (Kz 62), § 13b-Leistungsbezüge 3837/1407 (Kz 46/47/67), ' +
    'innergem. Erwerb 3804/3809/1404 (Kz 89/61), steuerfreie Umsätze 4125 (Kz 41), ' +
    '4150 (Kz 43), 4100/4105 (Kz 48), nicht steuerbare Auslandsumsätze 4338/4339 (Kz 45).' +
    '<br><b>Versteuerungsart:</b> ' + vartText +
    ' (Einstellung in den Unternehmensdaten.)</div>';
  if (klein) {
    html += '<div class="box box-warn"><b>Kleinunternehmer (§ 19 UStG)</b>Laut ' +
      'Unternehmensdaten wird die Kleinunternehmerregelung angewendet: kein ' +
      'USt-Ausweis, kein Vorsteuerabzug. Eine Voranmeldung ist dann regelmäßig ' +
      'nicht abzugeben — <b>außer</b> es wird Steuer nach § 13b UStG geschuldet ' +
      '(bezogene Auslands-Leistungen, Konto 3837): die ist auch als ' +
      'Kleinunternehmer anzumelden (§ 18 Abs. 4a UStG) und nicht als Vorsteuer ' +
      'abziehbar.</div>';
  }
  html += '<div class="karte"><h2>Zeitraum</h2><div class="gitter g3">' +
    feldWrap('von', '', '<input type="date" id="ustVon" value="' + esc(von0) + '">') +
    feldWrap('bis', '', '<input type="date" id="ustBis" value="' + esc(bis0) + '">') +
    '</div></div>';
  html += '<div class="karte"><h2>Sonderfälle</h2><div class="karte-hint">' +
    'Beträge, die sich nicht aus den Buchungen ergeben — jeweils netto eintragen, ' +
    'sonst leer lassen. Auf 3837/1407 <b>gebuchte</b> § 13b-Beträge fließen ' +
    'automatisch ein (Kz 46/47) — hier nicht noch einmal eintragen.</div>' +
    '<div class="gitter g2">' +
    feldWrap('§ 13b NICHT gebucht: Drittland/Bauleistungen 19 % (netto) → Kz 84/85', '',
      '<input type="number" step="0.01" id="ust13b19">') +
    feldWrap('§ 13b NICHT gebucht: Drittland/Bauleistungen 7 % (netto) → Kz 84/85', '',
      '<input type="number" step="0.01" id="ust13b7">') +
    feldWrap('Davon Drittland/Bauleistung in den GEBUCHTEN § 13b-Beträgen (netto) → Kz 84/85', '',
      '<input type="number" step="0.01" id="ust13bDritt">') +
    feldWrap('Steuerfreie Umsätze MIT Vorsteuerabzug, NICHT gebucht', '',
      '<input type="number" step="0.01" id="ustSfMit">') +
    feldWrap('Steuerfreie Umsätze OHNE Vorsteuerabzug (§ 4 Nr. 8-29), NICHT gebucht', '',
      '<input type="number" step="0.01" id="ustSfOhne">') +
    '</div></div><div id="ustvaErgebnis"></div>';
  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () { setView('editor'); };

  function zeile(kz, txt, betrag, opt) {
    opt = opt || {};
    return '<tr class="' + (opt.summe ? 'zeile-summe' : 'zeile-R') + '">' +
      '<td class="mono">' + (kz || '') + '</td><td class="p-lbl">' + txt + '</td>' +
      '<td class="p-wert"><span class="wert-ro">' + geld(betrag) + '</span></td></tr>';
  }
  function zahl(id) { var el = m.querySelector('#' + id); return el ? Berechnung.num(el.value) : 0; }
  function zeigen() {
    var von = m.querySelector('#ustVon').value, bis = m.querySelector('#ustBis').value;
    var u = Ustva.berechne(a.buchungen, von, bis, {
      versteuerungsart: vart, kleinunternehmer: klein,
      eigeneKonten: (S.unternehmen && S.unternehmen.eigeneKonten) || [],
      rc13b: { netto19: zahl('ust13b19'), netto7: zahl('ust13b7') },
      gebucht13b: { drittlandNetto: zahl('ust13bDritt') },
      steuerfrei: { mitVorsteuer: zahl('ustSfMit'), ohneVorsteuer: zahl('ustSfOhne') }
    });
    if (u.gesperrt) {
      document.getElementById('ustvaErgebnis').innerHTML =
        '<div class="box box-warn"><b>Aufbereitung gesperrt</b>' + esc(u.sperrgrund) + '</div>';
      return;
    }
    var h = '<div class="karte"><h2>Kennzahlen</h2><table class="pos-tab">' +
      zeile('81', 'Steuerpflichtige Umsätze zum Steuersatz 19 % (netto)', u.kz81) +
      zeile('86', 'Steuerpflichtige Umsätze zum Steuersatz 7 % (netto)', u.kz86) +
      zeile('', 'Umsatzsteuer 19 %', u.ust19) +
      zeile('', 'Umsatzsteuer 7 %', u.ust7) +
      (u.kz46 ? zeile('46', 'Bezogene EU-Leistungen § 13b Abs. 1 UStG (Bemessungsgrundlage, netto)', u.kz46) : '') +
      (u.kz47 ? zeile('47', 'Steuer auf bezogene EU-Leistungen (§ 13b Abs. 1 UStG)', u.kz47) : '') +
      (u.kz84 ? zeile('84', 'Andere Leistungen § 13b Abs. 2 UStG (Bemessungsgrundlage, netto)', u.kz84) : '') +
      (u.kz85 ? zeile('85', 'Steuer auf andere Leistungen (§ 13b Abs. 2 UStG)', u.kz85) : '') +
      (u.kz89 ? zeile('89', 'Innergemeinschaftliche Erwerbe 19 % (Bemessungsgrundlage, netto)', u.kz89) : '') +
      (u.ustErwerbGebucht ? zeile('', 'Steuer auf innergemeinschaftliche Erwerbe (Konto 3804)', u.ustErwerbGebucht) : '') +
      (u.kz41 ? zeile('41', 'Innergemeinschaftliche Lieferungen (§ 4 Nr. 1b UStG, an Abnehmer mit USt-IdNr.)', u.kz41) : '') +
      (u.kz43 ? zeile('43', 'Weitere steuerfreie Umsätze mit Vorsteuerabzug (Ausfuhr, § 4 Nr. 2-7 UStG)', u.kz43) : '') +
      (u.kz48 ? zeile('48', 'Steuerfreie Umsätze ohne Vorsteuerabzug (§ 4 Nr. 8-29 UStG)', u.kz48) : '') +
      (u.kz45 ? zeile('45', 'Übrige nicht steuerbare Umsätze (Leistungsort nicht im Inland)', u.kz45) : '') +
      zeile('', '= Umsatzsteuer', Berechnung.cent(u.ustBerechnet + u.kz85 + u.kz47 + u.ustErwerbGebucht), { summe: true }) +
      zeile('66', 'Abziehbare Vorsteuerbeträge aus Rechnungen', u.kz66) +
      (u.kz67 ? zeile('67', 'Vorsteuer aus Leistungen i. S. d. § 13b UStG', u.kz67) : '') +
      (u.kz61 ? zeile('61', 'Vorsteuer aus dem innergemeinschaftlichen Erwerb', u.kz61) : '') +
      (u.kz62 ? zeile('62', 'Entstandene Einfuhrumsatzsteuer', u.kz62) : '') +
      zeile('83', 'Verbleibende Umsatzsteuer-Vorauszahlung', u.kz83, { summe: true }) +
      '</table>';
    h += '<div class="karte-hint" style="margin-top:8px">' +
      (u.kz83 < 0 ? 'Negativer Wert = Vorsteuerüberschuss (Erstattung). ' : '') +
      'In der Buchhaltung erfasste Umsatzsteuer (Konten 3806/3801): ' +
      geld(u.ustGebucht) + ' EUR' +
      (Math.abs(u.ustGebucht - u.ustBerechnet) > 0.5
        ? ' — weicht von der aus den Netto-Erlösen berechneten USt ab; bitte die ' +
          'USt-Buchungen prüfen.'
        : '.') + '</div></div>';
    (u.hinweise || []).forEach(function (hw) {
      h += '<div class="box box-warn">' + esc(hw) + '</div>';
    });
    document.getElementById('ustvaErgebnis').innerHTML = h;
  }
  ['ustVon', 'ustBis', 'ust13b19', 'ust13b7', 'ust13bDritt', 'ustSfMit', 'ustSfOhne'].forEach(function (id) {
    var el = m.querySelector('#' + id);
    if (el) el.addEventListener('input', zeigen);
  });
  zeigen();
}

/* ===========================================================================
 * KAPITALERTRAGSTEUER  -  Assistent zur Gewinnausschüttung
 * ========================================================================= */
function renderKapst(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  if (a.art !== 'JAHRESABSCHLUSS') { setView('editor'); return; }
  a.kapst = a.kapst || {};
  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>';
  html += '<div class="kopf"><h1>Kapitalertragsteuer &ndash; ' + esc(a.bezeichnung) +
    '</h1><p>Bei einer Gewinnausschüttung behält die GmbH Kapitalertragsteuer ein ' +
    'und meldet sie an. Dieser Assistent berechnet die Beträge.</p></div>';
  html += '<div class="box box-info"><b>Kapitalertragsteuer</b>Auf eine offene ' +
    'Gewinnausschüttung fallen 25 % Kapitalertragsteuer zzgl. 5,5 % Solidaritäts' +
    'zuschlag auf die Kapitalertragsteuer an (§§ 43, 43a EStG). Die GmbH behält ' +
    'den Betrag ein, zahlt nur den Nettobetrag aus und meldet die Steuer ' +
    'elektronisch über ELSTER an. Bei regulären GmbH-Ausschüttungen den steuerlichen Zufluss nach § 44 Abs. 1 und 2 EStG anhand von Beschluss und Fälligkeit prüfen. Die Steuer ist grundsätzlich zu diesem Zeitpunkt abzuführen. ' +
    'Eine etwaige Kirchensteuer der Gesellschafter ist hier nicht ' +
    'abgebildet.</div>';
  html += '<div class="karte"><h2>Angaben</h2><div class="gitter g2">' +
    feldWrap('Ausschüttungsbetrag brutto (EUR)', 'beschlossene Ausschüttung',
      '<input class="zahl" type="text" inputmode="decimal" id="ksBrutto" value="' +
      eingabeWert(a.kapst.brutto) + '">') +
    feldWrap('Steuerlicher Zuflusstag (§ 44 EStG)', '',
      '<input type="date" id="ksDatum" value="' + esc(a.kapst.datum || '') + '">') +
    '</div></div><div id="ksErgebnis"></div>';
  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () {
    speichereStill(function () { setView('editor'); });
  };
  function zeile(lbl, betrag, summe) {
    return '<tr class="' + (summe ? 'zeile-summe' : 'zeile-R') + '"><td class="p-lbl">' +
      lbl + '</td><td class="p-wert"><span class="wert-ro">' + geld(betrag) +
      '</span></td></tr>';
  }
  function zeigen() {
    var brutto = Berechnung.num(m.querySelector('#ksBrutto').value);
    var datum = m.querySelector('#ksDatum').value;
    a.kapst.brutto = brutto; a.kapst.datum = datum;
    var kapst = Berechnung.cent(brutto * 0.25);
    var soli = Berechnung.cent(kapst * 0.055);
    var abzug = Berechnung.cent(kapst + soli);
    var frist = datum;
    var h = '<div class="karte"><h2>Berechnung</h2><table class="pos-tab">' +
      zeile('Ausschüttung brutto', brutto) +
      zeile('Kapitalertragsteuer 25 %', kapst) +
      zeile('Solidaritätszuschlag 5,5 % der Kapitalertragsteuer', soli) +
      zeile('= einzubehaltender Steuerabzug', abzug, true) +
      zeile('= Nettoauszahlung an die Gesellschafter', Berechnung.cent(brutto - abzug), true) +
      '</table><div class="karte-hint" style="margin-top:8px">' +
      (frist ? 'Abführung bei bestätigtem Zufluss am <b>' + datumDe(frist) + '</b>. ' : '') +
      'Buchung: der einbehaltene Steuerabzug auf Konto 3700 (Verbindlichkeiten aus ' +
      'Steuern), die Nettoauszahlung über das Bankkonto. Den ' +
      'Ergebnisverwendungsbeschluss erzeugt der Reiter „Gesellschafterbeschlüsse".' +
      '</div></div>';
    document.getElementById('ksErgebnis').innerHTML = h;
  }
  m.querySelector('#ksBrutto').addEventListener('input', zeigen);
  m.querySelector('#ksDatum').addEventListener('input', zeigen);
  zeigen();
}

/* ===========================================================================
 * BWA  -  Betriebswirtschaftliche Auswertung
 * ========================================================================= */
/* Leitet aus der GuV eines Abschlusses die BWA-Kennzahlen ab. */
function bwaDaten(a, r) {
  var w = r.guv.werte || {};
  var v = a.guvVerfahren || 'GKV';
  function g(id) { return Berechnung.num(w[id]); }
  if (v === 'GKV') {
    var umsatz = g('gkv.1');
    var gesamt = Berechnung.cent(umsatz + g('gkv.2') + g('gkv.3'));
    var material = g('gkv.5');
    var rohertrag = Berechnung.cent(gesamt - material);
    var personal = g('gkv.6'), abschr = g('gkv.7'), sonstA = g('gkv.8'), sonstE = g('gkv.4');
    var betrErg = Berechnung.cent(rohertrag - personal - abschr - sonstA + sonstE);
    var finErg = Berechnung.cent(g('gkv.9') + g('gkv.10') + g('gkv.11') -
                                 g('gkv.12') - g('gkv.13'));
    var vorSt = Berechnung.cent(betrErg + finErg);
    var steuern = Berechnung.cent(g('gkv.14') + g('gkv.16'));
    return { verfahren: v, voll: true,
      zeilen: [
        ['Umsatzerlöse', umsatz],
        ['Bestandsveränderung / aktivierte Eigenleistung', Berechnung.cent(g('gkv.2') + g('gkv.3'))],
        ['= Gesamtleistung', gesamt, 'Z'],
        ['− Materialaufwand', -material],
        ['= Rohertrag', rohertrag, 'Z'],
        ['− Personalaufwand', -personal],
        ['− Abschreibungen', -abschr],
        ['− sonstige betriebliche Aufwendungen', -sonstA],
        ['+ sonstige betriebliche Erträge', sonstE],
        ['= Betriebsergebnis', betrErg, 'Z'],
        ['+ Finanzergebnis', finErg],
        ['= Ergebnis vor Steuern', vorSt, 'Z'],
        ['− Steuern', -steuern],
        ['= Jahresergebnis', Berechnung.cent(vorSt - steuern), 'S']
      ],
      umsatz: umsatz, gesamtleistung: gesamt, rohertrag: rohertrag,
      personal: personal, ergebnis: Berechnung.cent(vorSt - steuern) };
  }
  var umsatzX = v === 'UKV' ? g('ukv.1') : g('kst.1');
  return { verfahren: v, voll: false,
    zeilen: [['Umsatzerlöse', umsatzX],
             ['= Jahresergebnis', r.guv.jahresergebnis, 'S']],
    umsatz: umsatzX, ergebnis: r.guv.jahresergebnis };
}
function renderBwa(m) {
  var a = S.aktiv;
  if (!a) { setView('start'); return; }
  if (a.art !== 'JAHRESABSCHLUSS') { setView('editor'); return; }
  var r = Berechnung.berechne(a);
  var d = bwaDaten(a, r);
  var html = '<span class="zurueck" data-z="editor">&larr; zurück zum Editor</span>';
  html += '<div class="kopf"><h1>BWA &ndash; ' + esc(a.bezeichnung) + '</h1>' +
    '<p>Betriebswirtschaftliche Auswertung aus der Gewinn- und Verlustrechnung — ' +
    'eine interne Auswertung, keine amtliche Rechnung.</p></div>';
  if (!d.voll) {
    html += '<div class="box box-info">Die strukturierte BWA leitet sich aus der ' +
      'Gesamtkosten-Gliederung ab. Dieser Abschluss nutzt das ' +
      (d.verfahren === 'UKV' ? 'Umsatzkostenverfahren' : 'verkürzte Kleinst-Verfahren') +
      ' — ausgewiesen werden Umsatz, Jahresergebnis und die Bilanzkennzahlen.</div>';
  }
  html += '<div class="karte"><h2>Kurzfristige Erfolgsrechnung</h2><table class="pos-tab">';
  d.zeilen.forEach(function (z) {
    var cls = z[2] === 'S' ? 'zeile-summe' : (z[2] === 'Z' ? 'zeile-Z' : 'zeile-R');
    html += '<tr class="' + cls + '"><td class="p-lbl">' + esc(z[0]) + '</td>' +
      '<td class="p-wert"><span class="wert-ro">' + geld(z[1]) + '</span></td></tr>';
  });
  html += '</table></div>';
  function proz(zaehler, nenner) {
    return nenner ? (Math.round(zaehler / nenner * 1000) / 10).toLocaleString('de-DE') + ' %'
                  : '–';
  }
  function kz(lbl, wert) {
    return '<tr class="zeile-R"><td class="p-lbl">' + lbl + '</td>' +
      '<td class="p-wert"><span class="wert-ro">' + wert + '</span></td></tr>';
  }
  html += '<div class="karte"><h2>Kennzahlen</h2><table class="pos-tab">' +
    kz('Umsatzrentabilität (Jahresergebnis / Umsatz)', proz(d.ergebnis, d.umsatz));
  if (d.voll) {
    html += kz('Rohertragsquote (Rohertrag / Gesamtleistung)',
      proz(d.rohertrag, d.gesamtleistung)) +
      kz('Personalkostenquote (Personal / Gesamtleistung)',
      proz(d.personal, d.gesamtleistung));
  }
  html += kz('Eigenkapitalquote (Eigenkapital / Bilanzsumme)',
    proz(r.bilanz.eigenkapital, r.bilanz.summeAktiva)) + '</table></div>';

  // Kommentar / Notizen zur BWA (z. B. fuer Bank, Gesellschafter, Steuerberater)
  html += '<div class="karte"><h2>Kommentar / Notizen</h2>' +
    '<div class="karte-hint">Freitext zur Erläuterung der BWA. Wird auf der ' +
    'Druckansicht (BWA-Block) mit ausgegeben — gut für Vorlage bei Bank oder ' +
    'Gesellschafterversammlung.</div>' +
    '<textarea id="bwaKommentar" rows="5" style="width:100%;font-family:inherit">' +
    esc(a.bwaKommentar || '') + '</textarea>' +
    '<div class="btn-reihe" style="margin-top:8px">' +
    '<button class="btn" id="bwaKomSpeichern">Kommentar speichern</button>' +
    '<span id="bwaKomStatus" class="bu-tag" style="margin-left:10px"></span></div></div>';

  m.innerHTML = html;
  m.querySelector('[data-z]').onclick = function () { setView('editor'); };
  var btn = m.querySelector('#bwaKomSpeichern');
  if (btn) btn.onclick = function () {
    a.bwaKommentar = document.getElementById('bwaKommentar').value;
    speichereStill(function () {
      var st = document.getElementById('bwaKomStatus');
      if (st) {
        st.textContent = 'gespeichert';
        setTimeout(function () { if (st) st.textContent = ''; }, 2500);
      }
    });
  };
}

/* ===========================================================================
 * FRISTEN & PFLICHTEN
 * ========================================================================= */
function renderFristen(m) {
  var html = '<div class="kopf"><h1>Fristen &amp; Pflichten</h1>' +
    '<p>Die wichtigsten gesetzlichen Pflichten rund um den Jahresabschluss einer ' +
    'kleinen GmbH.</p></div>';

  // Lebende Fristen-Uebersicht aus dem aktuellen Datenbestand
  var liveFristen = Fristen.naechsteFristen(S.unternehmen, S.abschluesse);
  if (liveFristen.length) {
    html += '<div class="karte"><h2>Aktuelle Fristen (aus deinen Daten)</h2>' +
      '<div class="karte-hint">Berechnet aus den Stichtagen deiner angelegten ' +
      'Abschlüsse — rot = verstrichen, gelb = innerhalb 30 Tagen, grün = > 30 Tage.</div>' +
      '<table class="liste"><thead><tr><th>Frist</th><th>Datum</th>' +
      '<th class="rechts">Resttage</th><th>Grundlage</th><th>Pflicht</th>' +
      '</tr></thead><tbody>';
    liveFristen.forEach(function (f) {
      var farbe = f.ampel === 'rot'  ? '#c14545'
                : f.ampel === 'gelb' ? '#e3b341'
                : '#5dc98f';
      var dot = '<span style="display:inline-block;width:10px;height:10px;' +
        'border-radius:50%;background:' + farbe + ';margin-right:6px"></span>';
      var rest = fristRest(f.restTage);
      var sprung = f.sprung
        ? ' <span class="btn btn-sm" data-fsprung="' + esc(JSON.stringify(f.sprung)) +
          '">öffnen</span>'
        : '';
      var ueb = f.uebermittlung
        ? '<div class="frist-uebermittlung" style="margin:3px 0 0 16px;font-size:11px;' +
          'color:#666;line-height:1.45">↪ ' + esc(f.uebermittlung.text) +
          (f.uebermittlung.link
            ? ' <a href="' + esc(f.uebermittlung.link) + '" target="_blank" rel="noopener">' +
              esc(f.uebermittlung.linkText || f.uebermittlung.link) + '</a>'
            : '') + '</div>'
        : '';
      html += '<tr><td>' + dot + esc(f.titel) + ueb + '</td>' +
        '<td class="mono">' + esc(f.frist) + '</td>' +
        '<td class="rechts mono">' + esc(rest) + '</td>' +
        '<td>' + esc(f.paragraph) + '</td>' +
        '<td>' + sprung + '</td></tr>';
    });
    html += '</tbody></table></div>';
  }

  html += '<div class="karte"><h2>Was ist abzugeben?</h2><table class="frist-tab"><tbody>' +
    fr('Eröffnungsbilanz', 'Zu Beginn des Handelsgewerbes (§ 242 Abs. 1 HGB). ' +
       'Elektronisch ans Finanzamt nach § 5b EStG.') +
    fr('Jahresabschluss aufstellen', 'Bilanz + GuV + Anhang. Kleine/Kleinst-GmbH: ' +
       'innerhalb von 6 Monaten nach dem Bilanzstichtag (§ 264 Abs. 1 S. 4 HGB), ' +
       'kein Lagebericht.') +
    fr('E-Bilanz ans Finanzamt', 'Bilanz und GuV elektronisch per Datenfernübertragung ' +
       '(§ 5b EStG), als XBRL über ERiC.') +
    fr('Offenlegung', 'Beim Unternehmensregister, innerhalb von 12 Monaten nach dem ' +
       'Bilanzstichtag (§ 325 Abs. 1a HGB). Kleine GmbH: nur Bilanz + Anhang. ' +
       'Kleinst-GmbH: nur Bilanz, Hinterlegung möglich (§ 326 HGB).') +
    fr('Körperschaft-, Gewerbe-, Umsatzsteuererklärung', 'Elektronisch über ELSTER. ' +
       'Ohne Berater regulär 7 Monate nach Jahresende.') +
    '</tbody></table></div>';

  html += '<div class="karte"><h2>Wenn die Offenlegung versäumt wird</h2>' +
    '<div class="box box-warn"><b>Ordnungsgeld &ndash; § 335 HGB</b>' +
    'Das Bundesamt für Justiz setzt bei verspäteter Offenlegung ein Ordnungsgeld fest ' +
    '(mindestens 2.500 EUR). Bei verspäteter Nachholung: Kleinst-GmbH ab 500 EUR, ' +
    'kleine GmbH ab 1.000 EUR.</div></div>';

  html += '<div class="karte"><h2>Aufbewahrung</h2><table class="frist-tab"><tbody>' +
    fr('10 Jahre', 'Jahresabschlüsse, Eröffnungsbilanzen, Inventare, Handelsbücher ' +
       '(§ 257 HGB, § 147 AO).') +
    fr('8 Jahre', 'Buchungsbelege (seit 2025 verkürzt durch das 4. Bürokratie' +
       'entlastungsgesetz).') +
    fr('6 Jahre', 'Empfangene und abgesandte Handels-/Geschäftsbriefe.') +
    '</tbody></table></div>';

  html += '<div class="box box-info"><b>Wichtiger Hinweis</b>Dieses Tool unterstützt dich ' +
    'bei der Erstellung der Bilanzen, ersetzt aber keine Steuer- oder Rechtsberatung. ' +
    'Bei komplexen Sachverhalten (Sacheinlagen, latente Steuern, Bewertungsfragen) ziehen ' +
    'Sie im Zweifel fachlichen Rat hinzu.</div>';

  m.innerHTML = html;
  m.querySelectorAll('[data-fsprung]').forEach(function (el) {
    el.onclick = function () {
      var s;
      try { s = JSON.parse(el.dataset.fsprung); } catch (e) { return; }
      if (s.abschlussId) mitSpeichern(function () { oeffneAbschluss(s.abschlussId, s.view); });
      else if (s.view) setView(s.view);
    };
  });
}

function fr(d, t) {
  return '<tr><td class="f-d">' + d + '</td><td>' + t + '</td></tr>';
}

/* ===========================================================================
 * BUCHUNGSHILFE  -  erklaerte Standardfaelle mit konkreten Buchungssaetzen
 * ========================================================================= */

/* Faktisches Zuordnungs-Label eines SKR04-Kontos (Bilanzseite/-posten bzw.
 * GuV-Kategorie) — genutzt vom Glossar UND der Konten-Suche der Buchungshilfe. */
function kontoZuordnungLabel(k) {
  if (k.seite === 'EBK') return 'Eröffnungsbilanzkonto (Verrechnungskonto)';
  if (k.seite === 'AKTIV' || k.seite === 'PASSIV') {
    return 'Bilanz ' + (k.seite === 'AKTIV' ? 'Aktiva' : 'Passiva') +
      (k.pos ? ' · Posten ' + k.pos : '') + ' (§ 266 HGB)';
  }
  var kat = SKR04.KAT_GUV[k.kat];
  return 'GuV · ' + (kat && kat.label ? kat.label : k.kat) + ' (§ 275 HGB)';
}

/* Treffer-HTML der SKR04-Konten-Suche (Glossar-Logik aus skr04-glossar.js). */
function kontenSucheHtml(q, max) {
  var hatGlossar = typeof SKR04Glossar !== 'undefined';
  if (!hatGlossar) return '';
  var res = SKR04Glossar.suche(SKR04.alleKonten(), q, max);
  if (!res.treffer.length) {
    return '<div class="karte-hint" style="margin-top:8px">Kein Konto gefunden — ' +
      'Suche nach Nummer (z. B. 4338), Name oder Stichwort (z. B. „Miete“).</div>';
  }
  var h = '<div class="karte-hint" style="margin-top:8px">' + res.gesamt +
    ' Konto/Konten gefunden' + (res.gesamt > res.treffer.length
      ? ' — die ersten ' + res.treffer.length + ' angezeigt, Suche verfeinern' : '') +
    '</div>';
  res.treffer.forEach(function (k) {
    var erkl = SKR04Glossar.erklaerung(k.nr);
    h += '<div style="margin-top:9px"><b class="mono">' + esc(k.nr) + '</b> &nbsp;<b>' +
      esc(k.name) + '</b>' +
      '<div class="karte-hint">' + esc(kontoZuordnungLabel(k)) +
      (erkl ? '<br>' + esc(erkl) : '') + '</div></div>';
  });
  return h;
}

function renderHilfe(m) {
  /* Kontonummer in den Buchungssatz-Tabellen anklickbar machen (nur reine
   * Nummern; Platzhalter wie "Sachkonto" bleiben Text). */
  function kontoZelle(s) {
    return /^\d{3,6}$/.test(String(s))
      ? '<span class="konto-klick" data-konto="' + s +
        '" title="Konto nachschlagen">' + s + '</span>'
      : esc(String(s));
  }
  /* Karte mit erklaerendem Text und optionaler Buchungssatz-Tabelle.
   * saetze: Array von [Soll-Konto, Haben-Konto, Geschaeftsvorfall]. */
  function fall(titel, text, saetze) {
    var h = '<div class="karte"><h2>' + titel + '</h2>';
    if (text) h += '<div class="karte-hint" style="margin-bottom:10px">' + text + '</div>';
    if (saetze && saetze.length) {
      h += '<table class="liste"><thead><tr><th>Soll</th><th>Haben</th>' +
        '<th>Geschäftsvorfall</th></tr></thead><tbody>';
      saetze.forEach(function (s) {
        h += '<tr><td class="mono">' + kontoZelle(s[0]) + '</td><td class="mono">' +
          kontoZelle(s[1]) + '</td><td>' + s[2] + '</td></tr>';
      });
      h += '</tbody></table>';
    }
    return h + '</div>';
  }

  var html = '<div class="kopf"><h1>Buchungshilfe &amp; Standardfälle</h1>' +
    '<p>Wie typische Geschäftsvorfälle einer GmbH gebucht werden — mit konkreten ' +
    'Buchungssätzen nach dem Kontenrahmen SKR04.</p></div>';

  html += '<div class="box box-info"><b>Grundprinzip</b>Jede Buchung hat ein Soll- und ' +
    'ein Haben-Konto und denselben Betrag auf beiden Seiten. In der Buchhaltung erzeugt ' +
    '„Salden in Bilanz/GuV übernehmen“ aus den Kontensalden automatisch Bilanz und GuV. ' +
    'Eine HGB-Bilanzposition (z. B. „Sachanlagen“) bündelt dabei mehrere Konten.</div>';

  /* Konten-Glossar direkt in der Buchungshilfe: jede Kontonummer in den
   * Beispielen ist anklickbar, zusätzlich freie Suche über den ganzen SKR04. */
  html += '<div class="karte" id="hilfeKontoKarte"><h2>Konto nachschlagen</h2>' +
    '<div class="karte-hint">Jede <span class="konto-klick">Kontonummer</span> in den ' +
    'Beispielen unten ist anklickbar — oder hier direkt suchen: Nummer, Name oder ' +
    'Stichwort; durchsucht den gesamten SKR04 samt Konten-Erklärungen.</div>' +
    feldWrap('Suche', 'z. B. 4338, „Verkaufsprovisionen“ oder „Miete“',
      '<input id="hilfeKontoSuche" placeholder="Konto-Nr., Name oder Stichwort">') +
    '<div id="hilfeKontoTreffer"></div></div>';

  html += fall('1. GmbH-Gründung &amp; Eröffnungsbilanz',
    'Die <b>Eröffnungsbilanz</b> wird direkt erfasst — sie hat kein Buchungsjournal. ' +
    'Standardfall: 25.000 € Stammkapital gezeichnet, 12.500 € auf die Bank eingezahlt, ' +
    'die zweite Hälfte noch ausstehend und nicht eingefordert. Im Kapitalblock: ' +
    '<i>Gezeichnetes Kapital</i> 25.000, <i>davon eingezahlt</i> 12.500, <i>davon ' +
    'eingefordert, aber unbezahlt</i> 0. Unter Aktiva <i>B.IV Kassenbestand/Bank</i> ' +
    '12.500. Die nicht eingeforderten 12.500 € werden offen vom gezeichneten Kapital ' +
    'abgesetzt (Nettomethode, § 272 Abs. 1 HGB) — die Bilanzsumme beträgt 12.500 €.',
    null);

  html += fall('2. Eröffnungsbuchungen — Saldenvortrag ins neue Jahr',
    'Eine Jahresabschluss-Buchhaltung beginnt nicht bei null: die Bestände der ' +
    'Eröffnungsbilanz (bzw. des Vorjahres) werden zu Jahresbeginn als Eröffnungs' +
    'buchungen gegen das Eröffnungsbilanzkonto <b>9000</b> übernommen. In der ' +
    'Buchhaltung macht das die Karte „Anfangsbestände“ automatisch — inklusive ' +
    'Vorjahresergebnis (auf 2970/2978) und nicht eingeforderter ausstehender ' +
    'Einlagen (auf 2910). Nach vollständigem Vortrag geht das Konto 9000 auf ' +
    'null auf. Schema:',
    [['Sachkonto', '9000', 'jeder Aktiv-Bestand (Bank, Anlagen, Forderungen …)'],
     ['9000', 'Sachkonto', 'jeder Passiv-Bestand (Verbindlichkeiten, Rückstellungen …)'],
     ['9000', '2900', 'gezeichnetes Kapital (Nennbetrag) ins neue Jahr'],
     ['2910', '9000', 'nicht eingeforderte ausstehende Einlagen (§ 272 Abs. 1 HGB)'],
     ['9000', '2970', 'Jahresüberschuss des Vorjahres als Gewinnvortrag'],
     ['2978', '9000', 'Jahresfehlbetrag des Vorjahres als Verlustvortrag'],
     ['1800', '9000', 'Beispiel: Bankguthaben 12.500 € ins neue Jahr']]);

  html += fall('3. Anlagevermögen &amp; Abschreibung',
    'Anlagegüter werden beim Kauf aktiviert und über die Nutzungsdauer abgeschrieben ' +
    '(AfA). Geringwertige Wirtschaftsgüter (GWG) dürfen sofort abgeschrieben werden.',
    [['0650', '1800', 'Büroeinrichtung gekauft, per Bank bezahlt'],
     ['0440', '1800', 'Maschine gekauft, per Bank bezahlt'],
     ['0670', '1800', 'geringwertiges Wirtschaftsgut (GWG) gekauft'],
     ['6260', '0670', 'GWG sofort abgeschrieben'],
     ['6220', '0650', 'jährliche Abschreibung (AfA) auf die Büroeinrichtung'],
     ['6221', '0240', 'jährliche Abschreibung auf ein Gebäude']]);

  html += '<div class="box box-info"><b>Aktivieren oder sofort als Aufwand?</b>' +
    'Anschaffungen über 800 € netto werden als Anlagevermögen aktiviert und über die ' +
    'Nutzungsdauer abgeschrieben. Bis 800 € netto sind es geringwertige Wirtschaftsgüter ' +
    '(GWG) und dürfen sofort abgeschrieben werden. Für Computerhardware und Software ' +
    'lässt die Finanzverwaltung eine Nutzungsdauer von einem Jahr zu (BMF-Schreiben vom ' +
    '22.02.2022) — wirtschaftlich also ebenfalls Sofortabschreibung. Laufende Kosten ' +
    '(Mobilfunk, Hosting, Abos) sind dagegen immer sofort Aufwand.</div>';

  html += fall('4. Digitale Betriebsmittel &amp; IT-Kosten',
    'Hardware, Software, Websites und laufende IT-Dienste — die häufigsten Fälle einer ' +
    'modernen GmbH. Der vereinfachte Kontenrahmen hat kein eigenes „EDV-Kosten“-Konto; ' +
    'laufende IT-Kosten laufen daher über „Telefon und Internet“ (6805) bzw. „sonstige ' +
    'betriebliche Aufwendungen“ (6300).',
    [['0650', '1800', 'PC, Mac oder Notebook gekauft (über 800 € netto, aktiviert)'],
     ['6220', '0650', 'Computer-Hardware abgeschrieben (Nutzungsdauer 1 Jahr möglich)'],
     ['0670', '1800', 'Smartphone/Handy bis 800 € netto gekauft (GWG)'],
     ['6260', '0670', 'GWG (Handy) sofort abgeschrieben'],
     ['0135', '1800', 'Software / Lizenz gekauft (aktiviert)'],
     ['6200', '0135', 'gekaufte Software abgeschrieben'],
     ['0135', '1800', 'Website von einer Agentur erstellen lassen (aktiviert)'],
     ['6200', '0135', 'Website abgeschrieben (Nutzungsdauer i. d. R. 3 Jahre)'],
     ['6805', '1800', 'Mobilfunk-/Telefonrechnung (laufend)'],
     ['6805', '1800', 'Internetanschluss (laufend)'],
     ['6300', '1800', 'Server-/Hosting-Gebühr (laufend)'],
     ['6300', '1800', 'Domain-Jahresgebühr (laufend)'],
     ['6300', '1800', 'Software-Abo / SaaS / Cloud-Dienst (laufend)'],
     ['6300', '3300', 'IT-Dienstleistung auf Rechnung (z. B. Programmierung)']]);

  html += fall('5. Laufende Einnahmen und Ausgaben',
    'Typische Geschäftsvorfälle des Jahres. Wird eine Rechnung nicht sofort bezahlt, ' +
    'läuft die Gegenbuchung über eine Forderung (1200) bzw. Verbindlichkeit (3300).',
    [['1800', '4400', 'Umsatzerlös erhalten — Nettobetrag (19 % USt)'],
     ['1800', '3806', 'darauf entfallende Umsatzsteuer 19 %'],
     ['1200', '4400', 'Leistung auf Rechnung erbracht (noch offen)'],
     ['1800', '1200', 'Kundenrechnung wird später bezahlt'],
     ['6310', '1800', 'Miete für Geschäftsräume gezahlt'],
     ['6020', '1800', 'Gehälter gezahlt'],
     ['6110', '1800', 'Sozialversicherungsbeiträge gezahlt'],
     ['6400', '1800', 'Versicherungsbeitrag gezahlt'],
     ['6825', '1800', 'Rechts- und Beratungskosten (Anwalt, Steuerberater)'],
     ['6650', '1800', 'Reisekosten gezahlt'],
     ['6855', '1800', 'Bankgebühren, Kontoführung, Depotgebühren (Nebenkosten Geldverkehr)'],
     ['6300', '3300', 'Lieferantenrechnung erhalten (noch offen)'],
     ['3300', '1800', 'Lieferantenrechnung bezahlt'],
     ['1800', '7100', 'Zinsen von der Bank erhalten'],
     ['7600', '1800', 'Körperschaftsteuer-Vorauszahlung ans Finanzamt']]);

  html += '<div class="box box-info"><b>Umsatzsteuer</b>Das Buchungsformular hat ein ' +
    'Soll- und ein Haben-Konto. Eine Rechnung mit Umsatzsteuer wird daher in zwei ' +
    'Buchungen erfasst: Nettoerlös auf das Erlöskonto (4400/4300), die Umsatzsteuer ' +
    'getrennt auf das USt-Konto (3806/3801). Bei Eingangsrechnungen analog mit ' +
    'Vorsteuer (1406/1401).</div>';

  html += '<div class="box box-info"><b>Wertpapiere: Umlauf- oder Anlagevermögen?</b>' +
    'Wertpapiere, die eine GmbH kurzfristig handelt, gehören ins <b>Umlaufvermögen</b> ' +
    '(Konto 1510, Bilanzposten B.III). Dort gilt das strenge Niederstwertprinzip ' +
    '(§ 253 Abs. 4 HGB): Sinkt der Kurs zum Bilanzstichtag unter die Anschaffungskosten, ' +
    'ist zwingend abzuschreiben. Dauerhaft gehaltene Beteiligungen sind dagegen ' +
    '<b>Finanzanlagen</b> (Konto 0820, Bilanzposten A.III). Die steuerliche Behandlung ' +
    'von Veräußerungsgewinnen und Dividenden (§ 8b KStG) bildet die Steuerschätzung ab.</div>';

  html += fall('6. Wertpapiergeschäfte (Trading- / vermögensverwaltende GmbH)',
    'Kauf, Verkauf und Bewertung von Wertpapieren des Umlaufvermögens. Gewinn oder ' +
    'Verlust eines Verkaufs ist die Differenz zwischen Verkaufserlös und Buchwert — er ' +
    'wird über ein eigenes Ertrags- (4906) bzw. Aufwandskonto (6905) erfasst. Ein ' +
    'Verkauf wird in zwei Buchungen abgebildet: zuerst der Erlös bis zur Höhe des ' +
    'Buchwerts, dann getrennt der realisierte Gewinn bzw. Verlust.',
    [['1510', '1800', 'Wertpapiere gekauft — Anschaffungskosten inkl. Spesen, per Bank bezahlt'],
     ['1800', '1510', 'Wertpapiere verkauft — Erlös bis zur Höhe des Buchwerts'],
     ['1800', '4906', 'realisierter Kursgewinn — Verkaufserlös über dem Buchwert'],
     ['6905', '1510', 'realisierter Kursverlust — Buchwert über dem Verkaufserlös'],
     ['7210', '1510', 'Abwertung zum Stichtag — Kurswert unter Anschaffungskosten (§ 253 Abs. 4 HGB)'],
     ['1800', '7000', 'Dividende / Beteiligungsertrag gutgeschrieben'],
     ['1800', '7100', 'Zinserträge (Anleihen, Tages- oder Festgeld)'],
     ['6855', '1800', 'Depot-, Order- oder sonstige Bankgebühren (Nebenkosten Geldverkehr)']]);

  html += fall('6a. Stillhaltergeschäfte und Optionsprämien',
    'Beim Stillhaltergeschäft (Verkauf einer Option) vereinnahmt die GmbH die Prämie ' +
    'sofort. Realisiert wird das Ergebnis erst bei Ausübung, Glattstellung oder Verfall ' +
    '— bis dahin ist ein <b>schwebendes Geschäft</b> entstanden. Droht am Bilanzstichtag ' +
    'ein Verlust (innerer Wert der Option übersteigt die vereinnahmte Prämie), ist eine ' +
    '<b>Drohverlustrückstellung</b> nach § 249 Abs. 1 HGB zu bilden (Standardkonto ' +
    'SKR04: 3070 Sonstige Rückstellungen). Steuerlich relevant: § 15 Abs. 4 Satz 3 EStG ' +
    'beschränkt Verluste aus Stillhaltergeschäften nur auf Termingeschäfte — für ' +
    'Optionsprämien gilt die volle Verrechnung. Praxis-Tipp: Vereinnahmte Prämien und ' +
    'Glattstellungsverluste in eigenen Unterkonten zu 4830/6300 führen (Eigene-Konten-' +
    'Verwaltung in den Stammdaten), damit der Steuerberater sie sofort findet.',
    [['1800', '4830', 'Optionsprämie als Stillhalter vereinnahmt (per Bank, Sonst. betr. Erträge)'],
     ['6300', '1800', 'Glattstellung mit Verlust — Differenz Prämie ./. Rückkaufpreis'],
     ['1800', '6300', 'Verfall der Option zugunsten des Stillhalters — Storno der Aufwandsbuchung entfällt; die Prämie bleibt Ertrag'],
     ['6300', '3070', 'Drohverlustrückstellung am Stichtag (§ 249 Abs. 1 HGB, sonstige Rückstellungen)'],
     ['3070', '6300', 'Auflösung der Drohverlustrückstellung im Folgejahr bei Glattstellung']]);

  html += fall('6b. Fremdwährung und Stichtagsbewertung (§ 256a HGB)',
    'Fremdwährungsbestände (USD-Depot, GBP-Forderung, CHF-Darlehen) werden am ' +
    'Bilanzstichtag bewertet — und zwar abhängig von der <b>Restlaufzeit</b>:<br>' +
    '<b>≤ 1 Jahr (§ 256a Satz 2 HGB):</b> zwingend zum Devisenkassamittelkurs am ' +
    'Stichtag — auch nach oben. Realisations- und Imparitätsprinzip sind hier ' +
    'außer Kraft.<br>' +
    '<b>> 1 Jahr:</b> es gelten die allgemeinen Bewertungsprinzipien — Vermögen ' +
    'nach Niederstwertprinzip (nur abwerten), Schulden nach Höchstwertprinzip ' +
    '(nur aufwerten).<br>' +
    'Der eingebaute Helper rechnet das korrekt vor; die Buchung erfolgt manuell ' +
    'als Sammelbuchung am Stichtag. Optionsprämien aus Fremdwährungsdepots ' +
    'durchlaufen separat den Stillhalter-Workflow (Abschnitt 6a).',
    [['1800', '4830', 'kurzfristige Forderung: Aufwertung am Stichtag (Sonst. betr. Ertrag)'],
     ['6300', '1800', 'kurzfristige Forderung: Abwertung am Stichtag (Sonst. betr. Aufwand)'],
     ['6300', '1510', 'langfristige Wertpapiere: Abwertung Niederstwert (§ 253 HGB)'],
     ['6300', '3150', 'langfristige Verbindlichkeit: Aufwertung Höchstwert (§ 252 HGB)']]);

  html += '<div class="box box-info"><b>Praxis</b>Für Erträge und Aufwendungen ' +
    'aus Währungsumrechnung sind im DATEV-SKR04 üblicherweise eigene Unterkonten ' +
    'angelegt (z. B. „4838 Erträge aus Währungsumrechnung" und „6886 Aufwendungen ' +
    'aus Währungsumrechnung"). OpenBilanz nutzt die Sammelposten 4830 / 6300 — bei ' +
    'Bedarf in <b>Stammdaten → Eigene Konten</b> ein passendes Unterkonto anlegen ' +
    'und in den Buchungen verwenden.</div>';

  html += fall('6c. Termingeschäfte (Futures, CFDs)',
    'Termingeschäfte werden über die laufende Variation Margin abgerechnet — der ' +
    'Broker bucht Tag für Tag Gewinne und Verluste gegen das Margin-Konto. Bilanz' +
    'wirksam wird das Ergebnis erst bei <b>Glattstellung</b>; bis dahin entsteht ' +
    'ein schwebendes Geschäft. Bei einer Trading-GmbH läuft die laufende Variation ' +
    'Margin über ein eigenes <b>Verrechnungskonto</b> (Vorschlag: 1361 als ' +
    'Sonstige Vermögensgegenstände); beim Stichtag wird der offene Saldo ' +
    'analysiert und ggf. eine Drohverlustrückstellung (3070, vgl. 6a) gebildet.<br>' +
    '<b>Steuerlich wichtig:</b> § 15 Abs. 4 Satz 3 EStG beschränkt Verluste aus ' +
    'Termingeschäften — sie sind nur mit gleichartigen Gewinnen verrechenbar. Die ' +
    'Steuerschätzung in OpenBilanz bildet diese Beschränkung nicht automatisch ab; ' +
    'ein Hinweis im Anhang ist empfehlenswert.',
    [['1361', '1800', 'Margin-Einzahlung an den Broker'],
     ['1361', '4906', 'tägliche Variation Margin: realisierter Gewinn'],
     ['6905', '1361', 'tägliche Variation Margin: realisierter Verlust'],
     ['1800', '1361', 'Margin-Rückzahlung bei Glattstellung der Position'],
     ['6300', '3070', 'Drohverlustrückstellung am Stichtag (offener Verlust droht)']]);

  html += fall('6d. Bitcoin-Mining — eigener Strom &amp; Strom vom Gesellschafter',
    'Mining durch eine GmbH ist stets gewerblich; geminte Coins sind Betriebs' +
    'vermögen und gehen zum <b>Marktkurs im Zugangszeitpunkt</b> als Betriebs' +
    'einnahme zu (BMF-Schreiben vom 06.03.2025 zu Kryptowerten; Tageskurs eines ' +
    'marktgängigen Kursportals dokumentieren). Den Bestand am besten auf einem ' +
    'eigenen Unterkonto zu 1300 „Sonstige Vermögensgegenstände“ führen ' +
    '(Stammdaten → Eigene Konten); handelsrechtlich ist auch ein vorsichtigerer ' +
    'Ansatz zu Herstellungskosten vertretbar — im Zweifel fachlichen Rat einholen.<br>' +
    '<b>Umsatzsteuer:</b> Block-Rewards und Transaktionsgebühren sind mangels ' +
    'identifizierbarem Leistungsempfänger <b>nicht steuerbar</b> (BMF vom ' +
    '27.02.2018); der spätere Umtausch in Euro ist steuerfrei nach § 4 Nr. 8 ' +
    'Buchst. b UStG (EuGH „Hedqvist“). Folge: Vorsteuer aus Strom und Hardware ' +
    'ist beim reinen Mining regelmäßig <b>nicht abziehbar</b> (§ 15 UStG).<br>' +
    '<b>Eigener Strom</b> (z. B. aus der eigenen PV-Anlage, Abschnitt 6e): kein ' +
    'gesonderter Buchungssatz — die Kosten stecken bereits in AfA und Betriebs' +
    'kosten der Anlage; einen „Innenumsatz“ gibt es nicht.<br>' +
    '<b>Strom von einer Privatperson</b> (typisch: das Rig steht beim Gesell' +
    'schafter): nur mit <b>im Voraus</b> geschlossener, schriftlicher und fremd' +
    'üblicher Vereinbarung — kWh-genau per Zwischenzähler, marktüblicher Preis. ' +
    'Beim beherrschenden Gesellschafter gilt das Rückwirkungsverbot; ohne saubere ' +
    'Abrechnung droht eine verdeckte Gewinnausschüttung (§ 8 Abs. 3 KStG). Die ' +
    'Privatperson rechnet ohne USt-Ausweis ab (i. d. R. Kleinunternehmer, § 19 ' +
    'UStG); wer nachhaltig gegen Entgelt liefert, wird selbst Unternehmer im ' +
    'Sinne des UStG.<br>' +
    '<b>Keine Haltefrist-Steuerfreiheit:</b> die 1-Jahres-Frist des § 23 EStG ' +
    'gilt nur für Privatpersonen — bei der GmbH unterliegen alle Veräußerungs' +
    'gewinne voll der KSt und GewSt.',
    [['0400', '1800', 'Mining-Hardware gekauft (aktiviert; AfA über die Nutzungsdauer)'],
     ['6220', '0400', 'AfA Mining-Hardware (1-Jahres-Regel für Computerhardware nicht gesichert — vgl. Abschnitt 4)'],
     ['1300', '4830', 'geminte Coins zum Tageskurs des Zugangs (Ertrag, nicht umsatzsteuerbar)'],
     ['6325', '3500', 'Stromabrechnung des Gesellschafters (Zwischenzähler, fremdüblicher Preis)'],
     ['3500', '1800', 'Stromabrechnung an den Gesellschafter ausgezahlt'],
     ['1800', '1300', 'Coins verkauft — Erlös bis zur Höhe des Buchwerts (steuerfrei § 4 Nr. 8b UStG)'],
     ['1800', '4906', 'Kursgewinn über dem Buchwert beim Verkauf'],
     ['6905', '1300', 'Kursverlust unter dem Buchwert beim Verkauf'],
     ['6300', '1300', 'Abwertung zum Stichtag (strenges Niederstwertprinzip, § 253 Abs. 4 HGB)']]);

  html += fall('6e. Stromverkauf &amp; PV-Einspeisung',
    'Liefert die GmbH Strom — Einspeisung ins Netz, Verkauf an Mieter oder ' +
    'Dritte —, ist das eine gewöhnliche Lieferung zu <b>19 % USt</b>. Der ' +
    'Nullsteuersatz des § 12 Abs. 3 UStG gilt nur für Kauf und Installation der ' +
    'PV-<i>Anlage</i>, nicht für den gelieferten Strom. Die EEG-Einspeise' +
    'vergütung des Netzbetreibers ist Entgelt (19 % bei Regelbesteuerung) und ' +
    'kommt meist als Gutschrift; die <b>Marktprämie</b> aus der Direktvermarktung ' +
    'ist dagegen ein echter, nicht steuerbarer Zuschuss (BMF vom 31.03.2025).<br>' +
    '<b>Eigenverbrauch</b> durch die GmbH selbst (z. B. fürs Mining, Abschnitt ' +
    '6d): kein Buchungssatz, kein Leistungsaustausch.<br>' +
    '<b>Stromsteuer:</b> Anlagen bis 2 MW mit Verbrauch/Lieferung im räumlichen ' +
    'Zusammenhang sind regelmäßig befreit (§ 9 Abs. 1 Nr. 3 StromStG). An die ' +
    'Registrierung im Marktstammdatenregister denken.<br>' +
    '<b>Gewerbesteuer:</b> bei einer Immobilien-GmbH mit erweiterter Grundstücks' +
    'kürzung ist Stromlieferung aus erneuerbaren Energien/Ladestationen nur bis ' +
    '<b>20 %</b> der Einnahmen unschädlich (§ 9 Nr. 1 Satz 3 Buchst. b GewStG) — ' +
    'darüber geht die Kürzung komplett verloren.',
    [['0400', '1800', 'PV-Anlage angeschafft (aktiviert; Lieferung/Installation 0 % USt, § 12 Abs. 3 UStG)'],
     ['6220', '0400', 'AfA PV-Anlage (Nutzungsdauer 20 Jahre)'],
     ['1200', '4400', 'Stromlieferung/Einspeisung abgerechnet — Nettobetrag (19 % USt)'],
     ['1200', '3806', 'Umsatzsteuer 19 % auf die Stromlieferung'],
     ['1800', '1200', 'Gutschrift des Netzbetreibers geht auf der Bank ein'],
     ['1800', '4830', 'Marktprämie aus Direktvermarktung (echter Zuschuss, nicht steuerbar)']]);

  html += fall('6f. Vermietung an andere Unternehmen — Herstellung &amp; laufender Betrieb',
    '<b>Objekt selbst errichten:</b> die Kosten der Erstellung sind keine ' +
    'sofortigen Betriebsausgaben, sondern <b>Herstellungskosten</b> (§ 255 ' +
    'Abs. 2 HGB) — Pflicht sind Einzelkosten (Material, Fertigung) plus ' +
    'angemessene Gemeinkosten, Wahlrechte bestehen für allgemeine Verwaltungs' +
    'kosten und Bauzeitzinsen (§ 255 Abs. 3 HGB); steuerlich sind die Wahl-' +
    'Gemeinkosten einzubeziehen (R 6.3 EStR). Während der Bauphase alles auf ' +
    '0700 „Anlagen im Bau“ sammeln — <b>vor Fertigstellung gibt es keine AfA</b>. ' +
    'Arbeiten eigene Mitarbeiter mit, neutralisiert das Konto 4820 „Andere ' +
    'aktivierte Eigenleistungen“ den Personalaufwand: er bleibt in der GuV ' +
    'stehen, der Gegenwert wandert ins Anlagevermögen. Mit Fertigstellung auf ' +
    '0240 „Geschäftsbauten“ umbuchen (bewegliche Mietobjekte: 0400/0500); ab ' +
    'dann Gebäude-AfA 3 % linear (§ 7 Abs. 4 EStG). Spätere Instandhaltung ist ' +
    'sofort Aufwand; nachträgliche Herstellungskosten (Erweiterung, wesentliche ' +
    'Verbesserung) werden wieder aktiviert.<br>' +
    '<b>Abrechnung der Miete:</b> Grundstücks-/Gebäudevermietung ist umsatz' +
    'steuerfrei (§ 4 Nr. 12 UStG) — dann gibt es aber keinen Vorsteuerabzug aus ' +
    'den Baukosten. Bei Vermietung an Unternehmer kann zur USt <b>optiert</b> ' +
    'werden (§ 9 Abs. 1 und 2 UStG; bei Grundstücken nur, wenn der Mieter aus' +
    'schließlich vorsteuerunschädliche Umsätze ausführt): dann 19 % USt auf die ' +
    'Miete und voller Vorsteuerabzug. Vermietung <b>beweglicher</b> Sachen ' +
    '(Maschinen, Server, Fahrzeuge) fällt nicht unter § 4 Nr. 12 — immer 19 %. ' +
    'Nebenkosten-Umlagen teilen als Nebenleistung das Schicksal der Miete.<br>' +
    '<b>Gewerbesteuer:</b> die reine Immobilien-GmbH kann die erweiterte ' +
    'Grundstückskürzung nutzen (§ 9 Nr. 1 Satz 2 GewStG, siehe Glossar) — ' +
    'Vermietung beweglicher Sachen oder zu viel Stromverkauf (Abschnitt 6e) ' +
    'gefährdet sie.',
    [['0700', '3300', 'Baurechnung während der Errichtung — Anlagen im Bau (keine AfA)'],
     ['1406', '3300', 'Vorsteuer aus Baukosten — nur bei USt-Option abziehbar'],
     ['0700', '4820', 'Eigenleistungen aktiviert (eigenes Personal auf der Baustelle)'],
     ['0240', '0700', 'Fertigstellung: Umbuchung auf Geschäftsbauten — AfA beginnt'],
     ['6221', '0240', 'Gebäude-AfA 3 % linear (§ 7 Abs. 4 EStG)'],
     ['1200', '4860', 'Mietrechnung an die Mieter-Firma — ohne Option steuerfrei (§ 4 Nr. 12 UStG)'],
     ['1200', '3806', 'Umsatzsteuer 19 % auf die Miete — nur bei Option (§ 9 UStG)'],
     ['1200', '4400', 'Vermietung beweglicher Sachen (Maschine, Server) — immer 19 % USt'],
     ['1800', '1200', 'Mieteingang auf der Bank'],
     ['6345', '1800', 'laufende Instandhaltung des Mietobjekts (sofort Aufwand)']]);

  html += fall('7. Jahresabschluss abschließen',
    'Sind alle Buchungen erfasst, in der Buchhaltung „Salden in Bilanz/GuV übernehmen“ ' +
    'klicken — die Kontensalden füllen Bilanz und GuV. Anschließend „Buchungen ' +
    'festschreiben“: festgeschriebene Buchungen sind unveränderlich (GoBD), Korrekturen ' +
    'nur noch per Stornobuchung. Den passenden Gesellschafterbeschluss zur Feststellung ' +
    'erzeugt der Reiter „Gesellschafterbeschlüsse“.', null);

  html += '<h2 style="margin-top:30px">E-Rechnung — Empfang &amp; Versand</h2>';

  html += fall('8. Eingangsrechnung einlesen (XRechnung oder ZUGFeRD-PDF)',
    'In der <b>Buchhaltung</b> die Karte „E-Rechnung (XRechnung / ZUGFeRD)“ aufrufen ' +
    'und entweder eine .xml (XRechnung in UBL- oder CII-Syntax) oder eine .pdf ' +
    '(ZUGFeRD-/Factur-X-Hybrid) auswählen. OpenBilanz extrahiert bei der PDF die ' +
    'eingebettete XML aus dem PDF/A-3-Anhang, erkennt das Profil, listet die ' +
    'Positionen und prüft die Plausibilität (Brutto = Netto + USt, Summe Positionen ' +
    '= Netto, Pflichtfelder § 14 UStG vorhanden). Mit dem Knopf „Als Eingangsrechnung ' +
    'buchen“ wird der folgende Standard-Buchungssatz erzeugt — das Aufwandskonto ' +
    'kannst du vorher auswählen.',
    [['6300', '3300', 'Eingangsrechnung (Netto) gegen Verbindlichkeiten aLuL'],
     ['1406', '3300', 'enthaltene Vorsteuer 19 % auf Verbindlichkeit umgehängt']]);

  html += '<div class="box box-info"><b>Empfangs-Pflicht seit 1.1.2025</b>' +
    'Jede inlandsansässige GmbH muss eingehende B2B-Rechnungen im strukturierten ' +
    'XRechnungs- oder ZUGFeRD-Format annehmen können. Eine reine PDF ohne XML genügt ' +
    'als Eingangsrechnung im B2B-Inland nicht mehr — Lieferanten dürfen sie übergangsweise ' +
    'weiter schicken, und zwar gestaffelt: <b>alle</b> Aussteller bis 31.12.2026, danach ' +
    'nur noch Aussteller mit Vorjahresumsatz ≤ 800.000 € bis 31.12.2027. Wer darüber ' +
    'liegt, muss ab 1.1.2027 selbst E-Rechnungen versenden; bis zum jeweiligen ' +
    'Fristende gilt die alte PDF/Papier-Form als legitimer Beleg.</div>';

  html += fall('9. Kunden &amp; eigene Rechnungs-Angaben pflegen',
    'Bevor du die erste Ausgangsrechnung schreibst, einmalig im Menü <b>Stammdaten → ' +
    'Kunden</b> einrichten:<br>' +
    '<b>(a) Eigene Rechnungs-Angaben</b> — Name auf der Rechnung, Anschrift, ' +
    'Steuernummer ODER USt-IdNr. (eines davon ist § 14 UStG-Pflicht), Bankverbindung ' +
    '(IBAN landet als SEPA-PaymentMeans im XML), Registergericht und HR-Nummer. ' +
    'Felder, die leer bleiben, werden automatisch aus den Unternehmensdaten gezogen.<br>' +
    '<b>(b) Rechnungsnummernkreis</b> — das Schema (z. B. <span class="mono">RE-{JAHR}-{NR:04}</span>) ' +
    'und die nächste Nummer. Der Zähler setzt beim Jahreswechsel automatisch zurück. ' +
    'Wichtig: § 14 UStG verlangt eine einmalig vergebene Rechnungsnummer — manuell ' +
    'reinpfuschen erst, wenn du wirklich verstehst was du tust.<br>' +
    '<b>(c) Kundenliste</b> — pro Kunde Name, Anschrift, Land (ISO-2: DE/AT/FR/…), ' +
    'USt-IdNr. (Pflicht bei § 13b oder innergemeinschaftlichen Geschäften), E-Mail. ' +
    'Die USt-IdNr. wird live strukturell geprüft (für DE/AT/NL/IT auch die Prüfziffer); ' +
    'im Selbst-Hosting-Modus gibt es zusätzlich einen „Online prüfen“-Knopf, der die ' +
    'qualifizierte Bestätigung beim VIES holt und das Ergebnis archiviert.', null);

  html += fall('10. Ausgangsrechnung erstellen und versenden',
    'Im jeweiligen Abschluss-Jahr <b>Ausgangsrechnungen → + Neue Rechnung</b>. ' +
    'Kunde auswählen, Datum + Leistungsdatum setzen, Steuerlogik wählen (Regelfall, ' +
    '§ 13b Reverse-Charge, innergem. Lieferung/Leistung, § 19 Kleinunternehmer, ' +
    '§ 4 steuerfrei), Positionen erfassen (Bezeichnung, Menge, Einheit, Einzelpreis, ' +
    'USt-Satz). Die Live-Vorschau zeigt sofort Brutto und den § 14-Pflichtcheck.<br><br>' +
    'Zwei Wege:<br>' +
    '<b>Entwurf speichern</b> — bleibt editierbar, noch keine Nummer, noch keine Buchung.<br>' +
    '<b>Versenden &amp; festschreiben</b> — vergibt die nächste freie Nummer aus dem ' +
    'Nummernkreis, erzeugt den Buchungssatz (siehe unten) und markiert beides als ' +
    'GoBD-fest (Hash in der Prüfkette). Danach nur noch per Stornobuchung änderbar.<br><br>' +
    'Buchungssatz für den Regelfall:',
    [['1200', '4400', 'Forderung aus Lieferungen und Leistungen (Netto, 19 %)'],
     ['1200', '3806', 'Umsatzsteuer 19 %'],
     ['1200', '4300', 'analog für Erlöse zu 7 %'],
     ['1200', '4336', '§ 13b — Erlöse Reverse-Charge, kein USt-Ausweis']]);

  html += fall('11. XRechnung-XML herunterladen (UBL oder CII)',
    'Im Rechnungs-Editor stehen unten zwei Download-Knöpfe: <b>XRechnung-UBL</b> und ' +
    '<b>XRechnung-CII</b>. Beides sind gleichberechtigte EN-16931-Syntaxen mit der ' +
    'KoSIT-Customization-ID für XRechnung 3.x. UBL ist im deutschen Markt etwas ' +
    'häufiger; CII ist die Basis für ZUGFeRD-Hybrid-PDFs. <br><br>' +
    'Vor der ersten produktiven Nutzung: die Datei mit dem KoSIT-Validator (Apache 2.0, ' +
    'externes Java-Tool) gegenprüfen — der prüft XSD und Schematron der amtlichen ' +
    'Regeln. Solange der Knopf in OpenBilanz die XML nur erzeugt, ohne sie extern ' +
    'validiert zu haben, bleibt die README-Zeile bei 🟡.', null);

  html += fall('12. ZUGFeRD-Hybrid-PDF erzeugen (optional)',
    'Wenn dein Empfänger zusätzlich zur reinen XRechnung-XML eine PDF mit ' +
    'eingebetteter XML wünscht (ZUGFeRD / Factur-X), gibt es im Rechnungs-Editor ' +
    'einen dritten Download-Knopf. Voraussetzung ist <b>einmalig</b>:<br><br>' +
    '<span class="mono" style="display:block;padding:8px;background:#f5f5f5;border-radius:4px">' +
    './tools/setup-pdf-lib.sh</span><br>' +
    'Das Skript lädt pdf-lib (MIT), das sRGB-ICC-Profil und die Liberation-Sans-Schrift ' +
    'einmal lokal nach <span class="mono">public/vendor/</span> — analog zu Pyodide/' +
    'Arelle. Kein Runtime-CDN, keine Drittabhängigkeit zur Laufzeit. Der ZUGFeRD-Knopf ' +
    'erscheint im UI automatisch, sobald das vendor-Asset vorhanden ist.<br><br>' +
    '<b>Konformitäts-Hinweis</b>: OpenBilanz erzeugt eine funktionierende Hybrid-PDF ' +
    'mit korrekt eingebetteter Factur-X-CII-XML — der Empfang via parseERechnungPdf ' +
    'liest sie roundtrip-sicher zurück. Volle PDF/A-3-Konformität (vollständiger ' +
    'XMP-Stream, OutputIntent mit ICC, Tagged-PDF) ist noch nicht extern Mustang-' +
    'validiert. Für reines B2B-Inland reicht die XRechnung-XML rechtlich ohnehin — ' +
    'die Hybrid-PDF ist Komfort, keine Pflicht.', null);

  html += fall('13. Hinweis zum Selbst-Hosting-Modus für VIES-Online-Prüfung',
    'Die qualifizierte USt-IdNr.-Bestätigung beim VIES funktioniert <b>nur im Selbst-' +
    'Hosting-Modus</b> (gestartet via <span class="mono">./start.sh</span> oder ' +
    '<span class="mono">node server.js</span>). Im reinen Website-Modus blockiert ' +
    'der Browser den Direkt-Aufruf an die EU-Stelle (kein CORS) — die strukturelle ' +
    'Offline-Prüfung bleibt aber überall verfügbar. Bei jedem Klick auf den ' +
    '„Online prüfen“-Knopf erscheint ein Datenschutz-Hinweis: außer der USt-IdNr. ' +
    'wird nichts an Dritte übertragen.', null);

  html += '<div class="box box-warn"><b>Keine Steuer- oder Rechtsberatung</b>Diese ' +
    'Beispiele sind eine vereinfachte Orientierung. Bei Sonderfällen (Sacheinlagen, ' +
    'gemischte Nutzung, Rückstellungen, latente Steuern) im Zweifel fachlichen Rat ' +
    'einholen.</div>';

  m.innerHTML = html;

  /* Konten-Suche binden: Tippen sucht live; Klick auf eine Kontonummer in den
   * Beispielen füllt die Suche und scrollt zur Karte. */
  var inp = document.getElementById('hilfeKontoSuche');
  var out = document.getElementById('hilfeKontoTreffer');
  function zeigeKonten() {
    var q = inp.value.trim();
    out.innerHTML = q ? kontenSucheHtml(q, 25) : '';
  }
  inp.addEventListener('input', zeigeKonten);
  m.querySelectorAll('.konto-klick').forEach(function (el) {
    if (!el.dataset.konto) return;            // reiner Demo-Text in der Hint-Zeile
    el.onclick = function () {
      inp.value = el.dataset.konto;
      zeigeKonten();
      var karte = document.getElementById('hilfeKontoKarte');
      if (karte && karte.scrollIntoView) karte.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  });
}

/* ===========================================================================
 * GLOSSAR  -  durchsuchbare Erklärung der HGB-, Steuer- und E-Bilanz-Begriffe
 * ========================================================================= */
var GLOSSAR = [
  { g: 'Bilanz & Jahresabschluss', t: 'Eröffnungsbilanz',
    e: 'Bestandsaufnahme von Vermögen und Schulden zu Beginn des Handelsgewerbes. Jede GmbH muss sie zur Gründung aufstellen (§ 242 Abs. 1 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Jahresabschluss',
    e: 'Bilanz, Gewinn- und Verlustrechnung und Anhang zum Ende jedes Geschäftsjahres (§ 242, § 264 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Bilanz',
    e: 'Gegenüberstellung von Vermögen (Aktiva) und Kapital/Schulden (Passiva) zum Stichtag; die Gliederung gibt § 266 HGB vor.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Gewinn- und Verlustrechnung (GuV)',
    e: 'Gegenüberstellung der Erträge und Aufwendungen eines Geschäftsjahres; sie endet mit dem Jahresüberschuss oder -fehlbetrag (§ 275 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Anhang',
    e: 'Erläuternder Teil des Jahresabschlusses mit den Bilanzierungsmethoden und gesetzlichen Pflichtangaben (§§ 284–288 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Gesamtkostenverfahren',
    e: 'GuV-Form, die alle Erträge und die nach Art gegliederten Aufwendungen einer Periode zeigt (§ 275 Abs. 2 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Umsatzkostenverfahren',
    e: 'GuV-Form, die den Umsatzerlösen die Herstellungskosten der verkauften Leistungen gegenüberstellt (§ 275 Abs. 3 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Größenklasse',
    e: 'Einstufung als Kleinst-, kleine, mittelgroße oder große Kapitalgesellschaft nach Bilanzsumme, Umsatz und Arbeitnehmerzahl (§ 267, § 267a HGB). Sie bestimmt den Umfang des Abschlusses.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Kleinstkapitalgesellschaft',
    e: 'Kleinste Größenklasse (§ 267a HGB); sie darf eine stark verkürzte Bilanz und GuV aufstellen und weitgehend auf den Anhang verzichten.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Anlagevermögen',
    e: 'Vermögensgegenstände, die dem Betrieb dauerhaft dienen — Posten A der Aktivseite (§ 266 Abs. 2 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Umlaufvermögen',
    e: 'Vermögensgegenstände, die nicht dauerhaft gehalten werden — Vorräte, Forderungen, Wertpapiere, Bank (Posten B der Aktivseite).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Gezeichnetes Kapital',
    e: 'Das im Gesellschaftsvertrag festgelegte Stammkapital der GmbH (Nennbetrag), mindestens 25.000 € (§ 272 Abs. 1 HGB, § 5 GmbHG).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Nettomethode',
    e: 'Ist das Stammkapital nicht voll eingezahlt, werden nicht eingeforderte Einlagen offen vom gezeichneten Kapital abgesetzt (§ 272 Abs. 1 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Rückstellung',
    e: 'Verbindlichkeit, die dem Grunde nach besteht, aber in Höhe oder Zeitpunkt ungewiss ist — etwa die Steuerrückstellung (§ 249 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Rechnungsabgrenzungsposten',
    e: 'Posten für Zahlungen, die einen Aufwand oder Ertrag eines anderen Geschäftsjahres betreffen (§ 250 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Nicht durch Eigenkapital gedeckter Fehlbetrag',
    e: 'Ausweis auf der Aktivseite, wenn Verluste das Eigenkapital übersteigen (§ 268 Abs. 3 HGB) — ein Warnsignal in Richtung Überschuldung.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Niederstwertprinzip',
    e: 'Vorsichtsgebot: Vermögensgegenstände sind höchstens mit den Anschaffungskosten, bei niedrigerem Wert mit diesem anzusetzen (§ 253 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Abschreibung (AfA)',
    e: 'Verteilung der Anschaffungs- oder Herstellungskosten eines Anlageguts als Aufwand über seine Nutzungsdauer.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Herstellungskosten',
    e: 'Kosten der Herstellung eines Vermögensgegenstands (§ 255 Abs. 2 HGB): Einzelkosten plus angemessene Gemeinkosten sind Pflicht, allgemeine Verwaltungskosten und Bauzeitzinsen Wahlrecht. Sie werden aktiviert und über die AfA verteilt — kein sofortiger Aufwand.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Anlagen im Bau',
    e: 'Noch nicht fertiggestellte Anlagegüter (SKR04-Konto 0700). Die Herstellungskosten werden hier gesammelt; die AfA beginnt erst mit der Fertigstellung.' },
  { g: 'Bilanz & Jahresabschluss', t: 'Anlagenspiegel',
    e: 'Übersicht über die Entwicklung des Anlagevermögens (Zugänge, Abgänge, Abschreibungen); Pflichtangabe ab der kleinen GmbH (§ 284 Abs. 3 HGB).' },
  { g: 'Bilanz & Jahresabschluss', t: 'Vorjahresspalte',
    e: 'Im Jahresabschluss ist zu jedem Posten der entsprechende Vorjahreswert anzugeben (§ 265 Abs. 2 HGB).' },
  { g: 'Steuern', t: 'Körperschaftsteuer (KSt)',
    e: 'Steuer der Kapitalgesellschaft auf ihren Gewinn; Satz 15 % bis 2027, danach stufenweise sinkend bis 10 % ab 2032.' },
  { g: 'Steuern', t: 'Solidaritätszuschlag',
    e: 'Zuschlag von 5,5 % auf die Körperschaftsteuer.' },
  { g: 'Steuern', t: 'Gewerbesteuer (GewSt)',
    e: 'Gemeindesteuer auf den Gewerbeertrag; Steuermesszahl 3,5 %, multipliziert mit dem Hebesatz der Gemeinde.' },
  { g: 'Steuern', t: 'Hebesatz',
    e: 'Von der Gemeinde festgelegter Prozentsatz, mit dem der Gewerbesteuer-Messbetrag multipliziert wird (z. B. 400 %).' },
  { g: 'Steuern', t: 'Zu versteuerndes Einkommen (zvE)',
    e: 'Bemessungsgrundlage der Körperschaftsteuer: der handelsrechtliche Gewinn nach den steuerlichen Korrekturen.' },
  { g: 'Steuern', t: '§ 8b KStG',
    e: 'Dividenden und Veräußerungsgewinne aus Kapitalbeteiligungen sind bei der GmbH zu 95 % steuerfrei — zentral für die vermögensverwaltende GmbH.' },
  { g: 'Steuern', t: 'Verlustvortrag',
    e: 'Verluste eines Jahres mindern den steuerpflichtigen Gewinn der Folgejahre; über 1 Mio € greift die Mindestbesteuerung (§ 10d EStG, § 10a GewStG).' },
  { g: 'Steuern', t: 'Verdeckte Gewinnausschüttung',
    e: 'Vermögensvorteil an einen Gesellschafter außerhalb eines offenen Gewinnbeschlusses; sie erhöht das zu versteuernde Einkommen (§ 8 Abs. 3 KStG).' },
  { g: 'Steuern', t: 'Kapitalertragsteuer',
    e: '25 % Abgeltungsteuer (zzgl. Solidaritätszuschlag), die die GmbH bei einer Gewinnausschüttung einbehält und ans Finanzamt abführt.' },
  { g: 'Steuern', t: 'Erweiterte Grundstückskürzung',
    e: 'Verwaltet eine GmbH ausschließlich eigenen Grundbesitz, bleibt der Grundstücksertrag praktisch gewerbesteuerfrei (§ 9 Nr. 1 Satz 2 GewStG). Unschädlich daneben: Strom aus erneuerbaren Energien/Ladestationen bis 20 % und übrige Nebeneinnahmen bis 5 % der Einnahmen (§ 9 Nr. 1 Satz 3 GewStG).' },
  { g: 'Steuern', t: 'Option zur Umsatzsteuer (§ 9 UStG)',
    e: 'Verzicht auf die Steuerfreiheit der Grundstücksvermietung (§ 4 Nr. 12 UStG): möglich nur bei Vermietung an Unternehmer, bei Grundstücken nur, wenn der Mieter ausschließlich vorsteuerunschädliche Umsätze ausführt — öffnet im Gegenzug den Vorsteuerabzug aus Bau- und laufenden Kosten.' },
  { g: 'Steuern', t: 'Kryptowerte & Mining',
    e: 'Bei einer GmbH sind geminte Coins stets Betriebsvermögen und gehen zum Marktkurs des Zugangs als Betriebseinnahme zu (BMF-Schreiben vom 06.03.2025). Block-Rewards sind nicht umsatzsteuerbar (BMF vom 27.02.2018), der Tausch in Euro ist steuerfrei (§ 4 Nr. 8b UStG).' },
  { g: 'Steuern', t: 'Anrechenbare ausländische Quellensteuer',
    e: 'Im Ausland auf Dividenden einbehaltene Steuer, die unter Voraussetzungen auf die deutsche Körperschaftsteuer angerechnet wird (§ 26 KStG).' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'E-Bilanz',
    e: 'Elektronische Übermittlung von Bilanz und GuV an das Finanzamt im XBRL-Format; Pflicht auch für die Eröffnungsbilanz (§ 5b EStG).' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'Taxonomie',
    e: 'Amtliches Gliederungsschema der E-Bilanz; die Finanzverwaltung gibt jährlich eine neue Kerntaxonomie heraus (aktuell Version 6.9).' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'XBRL',
    e: 'Standardisiertes XML-Format für Finanzberichte; die E-Bilanz wird als XBRL-Datei erzeugt.' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'ERiC',
    e: 'ELSTER Rich Client — die amtliche Software zur Übermittlung der E-Bilanz; sie ist registrierungspflichtig und nicht frei verteilbar.' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'GoBD',
    e: 'Grundsätze zur ordnungsmäßigen Führung und Aufbewahrung von Büchern in elektronischer Form — Verwaltungsvorgaben der Finanzverwaltung.' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'Festschreibung',
    e: 'Buchungen werden unveränderlich gesetzt; eine Korrektur ist danach nur noch per Stornobuchung möglich (§ 146 AO, GoBD).' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'SKR04',
    e: 'Standardkontenrahmen 04 — ein nach der Abschlussgliederung geordneter Kontenrahmen; OpenBilanz nutzt ihn in der Buchhaltung.' },
  { g: 'E-Bilanz, Buchhaltung & GoBD', t: 'Umsatzsteuer-Voranmeldung (UStVA)',
    e: 'Regelmäßige Meldung der Umsatzsteuer ans Finanzamt; die Zahllast ist die Umsatzsteuer abzüglich der abziehbaren Vorsteuer.' }
];
function renderGlossar(m) {
  var html = '<div class="kopf"><h1>Glossar</h1><p>Kurz erklärt: die HGB-, Steuer- ' +
    'und E-Bilanz-Begriffe sowie die SKR04-Konten, die in OpenBilanz vorkommen.</p></div>';
  html += '<div class="karte">' + feldWrap('Suche', 'Begriff, Paragraf oder Konto (Nr./Name)',
    '<input id="glsSuche" placeholder="z. B. Rückstellung, § 266 oder 1460">') + '</div>';
  html += '<div id="glsListe"></div>';
  m.innerHTML = html;
  var inp = document.getElementById('glsSuche');

  function zeichne() {
    var q = inp.value.trim().toLowerCase();
    var gruppen = [], idx = {};
    GLOSSAR.forEach(function (x) {
      if (q && (x.t + ' ' + x.e).toLowerCase().indexOf(q) < 0) return;
      if (idx[x.g] == null) { idx[x.g] = gruppen.length; gruppen.push({ g: x.g, eintr: [] }); }
      gruppen[idx[x.g]].eintr.push(x);
    });
    var h = '';
    gruppen.forEach(function (gr) {
      h += '<div class="karte"><h2>' + esc(gr.g) + '</h2>';
      gr.eintr.forEach(function (x) {
        h += '<div style="margin-bottom:9px"><b>' + esc(x.t) + '</b>' +
          '<div class="karte-hint">' + esc(x.e) + '</div></div>';
      });
      h += '</div>';
    });
    /* Konten-Sektion: ohne Suchbegriff nur die Konten MIT eigener Erklärung
     * (übersichtlich); mit Suchbegriff ALLE Konten des vollen SKR04 durchsuchen
     * (Nr, Name, Erklärtext), Treffer gedeckelt — gemeinsame Logik
     * SKR04Glossar.suche(), genutzt auch von der Buchungshilfe. */
    var hatGlossar = typeof SKR04Glossar !== 'undefined';
    var alleK = SKR04.alleKonten();           // einmal aufbauen (läuft je Tastendruck)
    var MAX = 80;
    var res = hatGlossar ? SKR04Glossar.suche(alleK, q, MAX)
      : { treffer: [], gesamt: 0 };
    if (res.treffer.length) {
      h += '<div class="karte"><h2>SKR04-Konten</h2>' +
        '<div class="karte-hint">' + (q
          ? res.gesamt + ' Konto/Konten gefunden' + (res.gesamt > MAX ? ' — die ersten ' + MAX + ' angezeigt, Suche verfeinern' : '')
          : 'Die häufigsten Konten mit Erklärung — über die Suche ist der gesamte Kontenrahmen (' +
            alleK.length + ' Konten) durchsuchbar.') + '</div>';
      res.treffer.forEach(function (k) {
        var erkl = SKR04Glossar.erklaerung(k.nr);
        h += '<div style="margin-bottom:9px"><b class="mono">' + esc(k.nr) + '</b> &nbsp;<b>' +
          esc(k.name) + '</b>' +
          '<div class="karte-hint">' + esc(kontoZuordnungLabel(k)) +
          (erkl ? '<br>' + esc(erkl) : '') + '</div></div>';
      });
      h += '</div>';
    }
    document.getElementById('glsListe').innerHTML = h ||
      '<div class="box box-info">Kein Begriff gefunden.</div>';
  }
  inp.addEventListener('input', zeichne);
  zeichne();
}

/* ===========================================================================
 * GESELLSCHAFTERBESCHLÜSSE  -  Generator fuer Beschlussvorlagen
 * ========================================================================= */
function renderBeschluesse(m) {
  var u = S.unternehmen || {};
  var typen = [
    ['feststellung', 'Feststellung des Jahresabschlusses'],
    ['ergebnis',     'Ergebnisverwendung (Gewinn/Verlust)'],
    ['einlagen',     'Einforderung ausstehender Einlagen'],
    ['gf',           'Geschäftsführer (Bestellung / Abberufung / Entlastung)'],
    ['freitext',     'Sonstiger Beschluss (Freitext)']
  ];
  var html = '<div class="kopf"><h1>Gesellschafterbeschlüsse</h1>' +
    '<p>Erzeugt Beschlussvorlagen für die Gesellschafterversammlung — ausfüllen, ' +
    'drucken oder als PDF speichern.</p></div>';
  html += '<div class="box box-warn no-print"><b>Muster, keine Rechtsberatung</b>Die ' +
    'erzeugten Texte sind unverbindliche Vorlagen. Ladungs- und Formvorschriften sowie ' +
    'der Gesellschaftsvertrag sind eigenverantwortlich zu beachten.</div>';

  html += '<div class="karte no-print"><h2>Beschluss</h2><div class="gitter g2">';
  html += feldWrap('Art des Beschlusses', '', '<select id="bsTyp">' +
    typen.map(function (t) { return '<option value="' + t[0] + '">' + t[1] + '</option>'; }).join('') +
    '</select>');
  html += feldWrap('Datum der Beschlussfassung', '', '<input type="date" id="bsDatum" value="' +
    new Date().toISOString().slice(0, 10) + '">');
  html += feldWrap('Ort der Beschlussfassung', '', '<input id="bsOrt" value="' +
    esc(u.ort || '') + '">');
  html += feldWrap('Gesellschafter', 'Namen durch Komma getrennt — für die Unterschriften',
    '<input id="bsGesellschafter" placeholder="z. B. Max Mustermann, Erika Mustermann">');
  html += '</div><div id="bsSpez" class="gitter g2" style="margin-top:2px"></div>' +
    '<div class="btn-reihe"><button class="btn btn-pri" id="bsErzeugen">' +
    'Beschluss erzeugen</button></div></div>';
  html += '<div id="bsDok"></div>';
  m.innerHTML = html;

  var bsTyp = m.querySelector('#bsTyp');
  function spez() { document.getElementById('bsSpez').innerHTML = bsSpezHtml(bsTyp.value); }
  bsTyp.onchange = spez;
  spez();
  m.querySelector('#bsErzeugen').onclick = function () { bsErzeugen(m); };
}

/* Typ-spezifische Formularfelder. */
function bsSpezHtml(typ) {
  if (typ === 'feststellung' || typ === 'ergebnis') {
    var jas = S.abschluesse.filter(function (x) { return x.art === 'JAHRESABSCHLUSS'; });
    if (!jas.length) {
      return '<div class="karte-hint">Noch kein Jahresabschluss vorhanden — bitte ' +
        'zuerst einen Jahresabschluss anlegen.</div>';
    }
    var h = feldWrap('Jahresabschluss', 'Bilanzsumme und Ergebnis werden übernommen',
      '<select id="bsAbschluss">' + jas.map(function (x) {
        return '<option value="' + esc(x.id) + '">' + esc(x.bezeichnung) + '</option>';
      }).join('') + '</select>');
    if (typ === 'ergebnis') {
      h += feldWrap('Ausschüttung an Gesellschafter (EUR)', 'leer = keine Ausschüttung',
        '<input class="zahl" type="text" inputmode="decimal" id="bsAussch">');
      h += feldWrap('Einstellung in Gewinnrücklagen (EUR)', 'leer = keine Einstellung',
        '<input class="zahl" type="text" inputmode="decimal" id="bsRuecklage">');
      h += '<div class="karte-hint" style="grid-column:1/-1">Der verbleibende Betrag ' +
        'wird automatisch auf neue Rechnung vorgetragen.</div>';
    }
    return h;
  }
  if (typ === 'einlagen') {
    var u = S.unternehmen || {};
    return feldWrap('Gezeichnetes Kapital / Stammkapital (EUR)', '',
        '<input class="zahl" type="text" inputmode="decimal" id="bsGez" value="' +
        eingabeWert(u.stammkapital) + '">') +
      feldWrap('Bereits eingezahlt (EUR)', '',
        '<input class="zahl" type="text" inputmode="decimal" id="bsEinbez">') +
      feldWrap('Jetzt einzufordern (EUR)', '',
        '<input class="zahl" type="text" inputmode="decimal" id="bsEinf">') +
      feldWrap('Zahlungsfrist', '', '<input type="date" id="bsFrist">');
  }
  if (typ === 'freitext') {
    return feldWrap('Betreff / Überschrift', 'z. B. Sitzverlegung der Gesellschaft',
        '<input id="bsFtTitel">') +
      '<label class="feld" style="grid-column:1/-1"><span class="lbl">Beschlusstext</span>' +
      '<textarea id="bsFtText" rows="7" placeholder="Die Gesellschafter beschließen …">' +
      '</textarea></label>';
  }
  /* gf */
  var un = S.unternehmen || {};
  return feldWrap('Vorgang', '', '<select id="bsGfArt">' +
      '<option value="bestellung">Bestellung zum Geschäftsführer</option>' +
      '<option value="abberufung">Abberufung als Geschäftsführer</option>' +
      '<option value="entlastung">Entlastung des Geschäftsführers</option>' +
      '</select>') +
    feldWrap('Name', '', '<input id="bsGfName" value="' +
      esc((un.geschaeftsfuehrer || [])[0] || '') + '">') +
    feldWrap('Wirkung zum / Datum', '', '<input type="date" id="bsGfDatum">') +
    feldWrap('Geschäftsjahr', 'nur bei Entlastung, z. B. 2025', '<input id="bsGfJahr">');
}

/* Liest das Formular, erzeugt das Dokument (laedt bei Bedarf den Abschluss). */
function bsErzeugen(m) {
  var typ = m.querySelector('#bsTyp').value;
  function wert(id) { var el = m.querySelector(id); return el ? el.value : ''; }
  var gemein = {
    datum: wert('#bsDatum'), ort: wert('#bsOrt'),
    gesellschafter: wert('#bsGesellschafter').split(',')
      .map(function (x) { return x.trim(); }).filter(Boolean)
  };
  if (typ === 'feststellung' || typ === 'ergebnis') {
    var sel = m.querySelector('#bsAbschluss');
    if (!sel) { alert('Bitte zuerst einen Jahresabschluss anlegen.'); return; }
    var spez = { aussch: Berechnung.num(wert('#bsAussch')),
                 ruecklage: Berechnung.num(wert('#bsRuecklage')) };
    Store.ladeAbschluss(sel.value).then(function (ab) {
      if (!ab) { alert('Jahresabschluss konnte nicht geladen werden.'); return; }
      bsDokZeigen(m, beschlussDok(typ, gemein, spez, ab));
    });
    return;
  }
  if (typ === 'einlagen') {
    bsDokZeigen(m, beschlussDok('einlagen', gemein, {
      gez: Berechnung.num(wert('#bsGez')), einbez: Berechnung.num(wert('#bsEinbez')),
      einf: Berechnung.num(wert('#bsEinf')), frist: wert('#bsFrist')
    }, null));
    return;
  }
  if (typ === 'freitext') {
    bsDokZeigen(m, beschlussDok('freitext', gemein, {
      titel: wert('#bsFtTitel'), text: wert('#bsFtText')
    }, null));
    return;
  }
  bsDokZeigen(m, beschlussDok('gf', gemein, {
    art: wert('#bsGfArt'), name: wert('#bsGfName'),
    datum: wert('#bsGfDatum'), jahr: wert('#bsGfJahr')
  }, null));
}

function bsDokZeigen(m, dokHtml) {
  var box = m.querySelector('#bsDok');
  box.innerHTML = '<div class="btn-reihe no-print" style="margin:16px 0">' +
    '<button class="btn btn-pri" id="bsDrucken">Drucken / als PDF speichern</button></div>' +
    '<div class="dok">' + dokHtml + '</div>';
  box.querySelector('#bsDrucken').onclick = function () { window.print(); };
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* Baut das vollstaendige Beschluss-Dokument. */
function beschlussDok(typ, g, s, ab) {
  function dat(iso, ersatz) { return iso ? datumDe(iso) : (ersatz || '—'); }
  var u = S.unternehmen || {};
  var firma = u.name || 'Gesellschaft';
  var sitz = ((u.plz || '') + ' ' + (u.ort || '')).trim();
  var h = '<h1>' + esc(firma) + '</h1>';
  h += '<div class="dok-sub">' + (sitz ? esc(sitz) : '') +
    (u.hrNummer ? (sitz ? ' &middot; ' : '') + esc(u.hrNummer) : '') + '</div>';
  h += '<h1 style="margin-top:14px">Beschluss der Gesellschafterversammlung</h1>';
  h += '<p>Die Gesellschafter der ' + esc(firma) + ' fassen am ' + dat(g.datum) +
    (g.ort ? ' in ' + esc(g.ort) : '') + ' folgenden Beschluss:</p>';
  h += beschlussText(typ, s, ab, dat);
  h += '<p style="margin-top:26px">' + esc(g.ort || '') + ', den ' + dat(g.datum) + '</p>';
  var namen = g.gesellschafter.length ? g.gesellschafter : ['', ''];
  h += '<div style="display:flex;gap:46px;flex-wrap:wrap;margin-top:30px">';
  namen.forEach(function (n) {
    h += '<div style="min-width:210px">' +
      '<div style="border-top:1px solid #444;padding-top:5px;font-size:13px">' +
      (esc(n) || '&nbsp;') + '</div>' +
      '<div style="font-size:11px;color:#666">Unterschrift Gesellschafter/in</div></div>';
  });
  h += '</div>';
  return h;
}

/* Liefert den eigentlichen Beschlusstext je Typ. */
function beschlussText(typ, s, ab, dat) {
  if (typ === 'feststellung') {
    var r = Berechnung.berechne(ab);
    var e = r.guv.jahresergebnis || 0;
    return '<h2>Feststellung des Jahresabschlusses</h2>' +
      '<p>Der von der Geschäftsführung aufgestellte Jahresabschluss zum ' +
      dat(ab.stichtag) + ' — bestehend aus Bilanz, Gewinn- und Verlustrechnung sowie ' +
      'Anhang — wird hiermit festgestellt.</p>' +
      '<p>Die Bilanzsumme beträgt ' + geld(r.bilanz.summeAktiva) + ' EUR. Das ' +
      'Geschäftsjahr schließt mit einem ' +
      (e >= 0 ? 'Jahresüberschuss' : 'Jahresfehlbetrag') + ' von ' +
      geld(Math.abs(e)) + ' EUR ab.</p>' +
      '<p class="dok-fussnote">Rechtsgrundlage: § 42a Abs. 2 GmbHG.</p>';
  }
  if (typ === 'ergebnis') {
    var r2 = Berechnung.berechne(ab);
    var erg = r2.guv.jahresergebnis || 0;
    if (erg < 0) {
      return '<h2>Verwendung des Jahresergebnisses</h2>' +
        '<p>Das Geschäftsjahr zum ' + dat(ab.stichtag) + ' schließt mit einem ' +
        'Jahresfehlbetrag von ' + geld(-erg) + ' EUR.</p>' +
        '<p>Der Jahresfehlbetrag wird auf neue Rechnung vorgetragen (Verlustvortrag).</p>' +
        '<p class="dok-fussnote">Rechtsgrundlage: § 29 GmbHG.</p>';
    }
    var aussch = Berechnung.cent(s.aussch), ruecklage = Berechnung.cent(s.ruecklage);
    var vortrag = Berechnung.cent(erg - aussch - ruecklage);
    var zeile = function (lbl, betrag) {
      return '<tr><td style="padding:3px 14px 3px 0">' + lbl + '</td>' +
        '<td style="text-align:right;font-variant-numeric:tabular-nums">' +
        geld(betrag) + ' EUR</td></tr>';
    };
    var h = '<h2>Verwendung des Jahresergebnisses</h2>' +
      '<p>Das Geschäftsjahr zum ' + dat(ab.stichtag) + ' schließt mit einem ' +
      'Jahresüberschuss von ' + geld(erg) + ' EUR. Über die Verwendung wird wie folgt ' +
      'beschlossen:</p><table style="margin:8px 0 4px"><tbody>' +
      zeile('Ausschüttung an die Gesellschafter', aussch) +
      zeile('Einstellung in die Gewinnrücklagen', ruecklage) +
      zeile('Vortrag auf neue Rechnung (Gewinnvortrag)', vortrag) +
      '</tbody></table>';
    if (aussch > 0) {
      h += '<p>Die Ausschüttung wird im Verhältnis der Geschäftsanteile ausgezahlt.</p>';
    }
    if (vortrag < -0.005) {
      h += '<p class="dok-fussnote" style="color:#a23">Hinweis: Ausschüttung und ' +
        'Einstellung übersteigen den Jahresüberschuss um ' + geld(-vortrag) +
        ' EUR — bitte die Beträge prüfen.</p>';
    }
    return h + '<p class="dok-fussnote">Rechtsgrundlage: § 29 GmbHG.</p>';
  }
  if (typ === 'einlagen') {
    var aus = Berechnung.cent(s.gez - s.einbez);
    var h2 = '<h2>Einforderung ausstehender Stammeinlagen</h2>' +
      '<p>Das Stammkapital der Gesellschaft beträgt ' + geld(s.gez) + ' EUR. Hierauf ' +
      'sind bisher ' + geld(s.einbez) + ' EUR eingezahlt; die ausstehenden Einlagen ' +
      'belaufen sich auf ' + geld(aus) + ' EUR.</p>' +
      '<p>Die Geschäftsführung wird angewiesen, von den Gesellschaftern ausstehende ' +
      'Einlagen in Höhe von <b>' + geld(s.einf) + ' EUR</b> einzufordern. Die ' +
      'eingeforderten Beträge sind bis zum ' + dat(s.frist, 'angegebenen Termin') +
      ' auf ein Geschäftskonto der Gesellschaft einzuzahlen.</p>';
    if (s.einf > aus + 0.005) {
      h2 += '<p class="dok-fussnote" style="color:#a23">Hinweis: Der einzufordernde ' +
        'Betrag übersteigt die ausstehenden Einlagen — bitte prüfen.</p>';
    }
    return h2 + '<p class="dok-fussnote">Rechtsgrundlage: § 46 Nr. 2 GmbHG.</p>';
  }
  if (typ === 'freitext') {
    var ftTitel = esc(s.titel) || 'Beschluss';
    var ftText = esc(s.text || '').replace(/\n/g, '<br>');
    return '<h2>' + ftTitel + '</h2><p>' + (ftText || '[Beschlusstext]') + '</p>';
  }
  /* gf */
  var name = esc(s.name) || '[Name]';
  if (s.art === 'abberufung') {
    return '<h2>Abberufung eines Geschäftsführers</h2>' +
      '<p>' + name + ' wird mit Wirkung zum ' + dat(s.datum, 'sofort') +
      ' als Geschäftsführer der Gesellschaft abberufen.</p>' +
      '<p class="dok-fussnote">Rechtsgrundlage: § 46 Nr. 5 GmbHG.</p>';
  }
  if (s.art === 'entlastung') {
    return '<h2>Entlastung der Geschäftsführung</h2>' +
      '<p>Dem Geschäftsführer ' + name + ' wird für das Geschäftsjahr ' +
      (esc(s.jahr) || '[Geschäftsjahr]') + ' Entlastung erteilt. Die Gesellschafter ' +
      'billigen die Geschäftsführung dieses Zeitraums.</p>' +
      '<p class="dok-fussnote">Rechtsgrundlage: § 46 Nr. 5 GmbHG.</p>';
  }
  return '<h2>Bestellung eines Geschäftsführers</h2>' +
    '<p>' + name + ' wird mit Wirkung zum ' + dat(s.datum, 'sofort') +
    ' zum Geschäftsführer der Gesellschaft bestellt. Die Vertretungsbefugnis richtet ' +
    'sich nach dem Gesellschaftsvertrag.</p>' +
    '<p class="dok-fussnote">Rechtsgrundlage: § 46 Nr. 5 GmbHG.</p>';
}

/* ===========================================================================
 * ANLAGENVERZEICHNIS & AfA
 * ---------------------------------------------------------------------------
 * Anlagengitter mit linearer und degressiver Abschreibung. Die Anlagegüter
 * werden unternehmensweit gehalten (S.unternehmen.anlagen); je Geschäftsjahr
 * ergeben sich AfA-Betrag und Buchwert. Aus dem Verzeichnis lassen sich der
 * Anlagenspiegel (§ 284 Abs. 3 HGB) und AfA-Buchungen für einen Jahres-
 * abschluss erzeugen.
 * ========================================================================= */

/* Standard-Abschreibungskonto (GuV) zu einem Anlage-Konto. */
function afaKontoZu(kontoNr) {
  var k = SKR04.kontoFinden(kontoNr);
  if (!k) return '6220';
  if (k.pos === 'A.I') return '6200';                 // immaterielle Vermögensgegenstände
  if (kontoNr === '0670') return '6260';              // GWG-Sofortabschreibung
  if (/^02/.test(kontoNr)) return '6221';             // Gebäude / grundstücksgleiche Bauten
  return '6220';                                      // sonstige Sachanlagen
}

/* AfA-Plan einer Anlage: [{ jahr, monate, afa, buchwert }] je Kalenderjahr.
 * Degressive AfA: höchstens das Dreifache der linearen, gedeckelt auf 30 %
 * (Regelung für bewegliche WG, Anschaffung 01.07.2025–31.12.2027); Wechsel zur
 * linearen Restwert-AfA, sobald diese höher ist. Erstes Jahr monatsgenau. */
function afaPlan(anlage) {
  var AK = Berechnung.num(anlage.anschaffungskosten);
  var ND = parseInt(anlage.nutzungsdauer, 10) || 0;
  var d = String(anlage.anschaffungsdatum || '');
  var jahr0 = parseInt(d.slice(0, 4), 10);
  var monat0 = parseInt(d.slice(5, 7), 10) || 1;
  if (!(AK > 0) || !ND || !jahr0) return [];
  var degressiv = anlage.methode === 'degressiv';
  var satz = Math.min(3 / ND, 0.30);
  var linJahr = AK / ND;
  // außerplanmäßige Teilwertabschreibung (§ 253 Abs. 3 S. 5/6 HGB)
  var twJahr = parseInt(String(anlage.teilwertDatum || '').slice(0, 4), 10) || 0;
  var twBetrag = Berechnung.num(anlage.teilwertBetrag);
  // Abgang (Verkauf/Verschrottung) - der Plan endet im Abgangsjahr
  var abJahr = parseInt(String(anlage.abgangDatum || '').slice(0, 4), 10) || 0;
  var abMonat = parseInt(String(anlage.abgangDatum || '').slice(5, 7), 10) || 12;
  var plan = [], bw = AK, jahr = jahr0, restMon = ND * 12;
  while (bw > 0.005 && plan.length < ND + 4 && restMon > 0) {
    var startM = (jahr === jahr0) ? monat0 : 1;
    var endM = (abJahr && jahr === abJahr) ? abMonat : 12;
    var mon = Math.max(0, endM - startM + 1);
    if (mon > restMon) mon = restMon;
    var afa;
    if (degressiv) {
      afa = Math.max(bw * satz * (mon / 12), restMon > 0 ? bw * mon / restMon : bw);
    } else {
      afa = linJahr * (mon / 12);
    }
    if (afa > bw) afa = bw;
    afa = Math.round(afa * 100) / 100;
    var tw = 0;
    if (twJahr === jahr && twBetrag > 0) {
      tw = Math.min(twBetrag, Math.round((bw - afa) * 100) / 100);
      if (tw < 0) tw = 0;
    }
    bw = Math.round((bw - afa - tw) * 100) / 100;
    var istAbgang = !!(abJahr && jahr === abJahr);
    plan.push({ jahr: jahr, monate: mon, afa: afa, teilwert: tw,
                buchwert: bw, abgang: istAbgang });
    restMon -= mon;
    if (istAbgang) break;             // nach dem Abgangsjahr endet der Plan
    jahr++;
  }
  // Rundungsrest in die letzte Zeile (nur ohne Abgang - beim Abgang bleibt
  // der Restbuchwert stehen und wird über die Abgangsbuchung ausgebucht)
  if (bw > 0.005 && plan.length && !plan[plan.length - 1].abgang) {
    var last = plan[plan.length - 1];
    last.afa = Math.round((last.afa + bw) * 100) / 100;
    last.buchwert = 0;
  }
  return plan;
}
/* AfA-Zeile eines Kalenderjahres. */
function afaImJahr(anlage, jahr) {
  var p = afaPlan(anlage), i;
  for (i = 0; i < p.length; i++) if (p[i].jahr === jahr) return p[i];
  if (p.length && jahr > p[p.length - 1].jahr)
    return { jahr: jahr, monate: 0, afa: 0, teilwert: 0, buchwert: 0 };
  return { jahr: jahr, monate: 0, afa: 0, teilwert: 0,
           buchwert: Berechnung.num(anlage.anschaffungskosten) };
}
/* kumulierte Abschreibung (planmäßige AfA + Teilwert) bis Jahresende. */
function afaKumuliert(anlage, jahr) {
  var s = 0;
  afaPlan(anlage).forEach(function (z) {
    if (z.jahr <= jahr) s += z.afa + (z.teilwert || 0);
  });
  return Math.round(s * 100) / 100;
}
/* Abgangsjahr einer Anlage (0 = kein Abgang erfasst). */
function abgangsJahr(anlage) {
  return parseInt(String((anlage && anlage.abgangDatum) || '').slice(0, 4), 10) || 0;
}
/* Restbuchwert zum Abgang (Buchwert am Ende des Abgangsjahres). */
function restbuchwertAbgang(anlage) {
  var p = afaPlan(anlage);
  var z = p[p.length - 1];
  return (z && z.abgang) ? z.buchwert : 0;
}
/* AfA-Verlauf einer Anlage als Tabelle. */
function afaVerlaufHtml(an) {
  var p = afaPlan(an);
  if (!p.length) return '<div class="karte-hint">Unvollständige Angaben — kein AfA-Plan.</div>';
  var h = '<table class="liste"><thead><tr><th>Jahr</th><th>Monate</th>' +
    '<th class="rechts">AfA</th><th class="rechts">Teilwert-AfA</th>' +
    '<th class="rechts">Buchwert Jahresende</th></tr></thead><tbody>';
  p.forEach(function (z) {
    h += '<tr><td class="mono">' + z.jahr + (z.abgang ? ' · Abgang' : '') + '</td>' +
      '<td class="mono">' + z.monate + '</td>' +
      '<td class="rechts mono">' + geld(z.afa) + '</td>' +
      '<td class="rechts mono">' + (z.teilwert ? geld(z.teilwert) : '–') + '</td>' +
      '<td class="rechts mono">' + geld(z.buchwert) + '</td></tr>';
  });
  return h + '</tbody></table>';
}
/* Anlagenspiegel eines Geschäftsjahres (§ 284 Abs. 3 HGB). */
function anlagenspiegelHtml(jahr) {
  var anlagen = (S.unternehmen && S.unternehmen.anlagen) || [];
  if (!anlagen.length) return '<div class="karte-hint">Keine Anlagegüter erfasst.</div>';
  var t = { ak: 0, kumA: 0, abg: 0, afa: 0, kumE: 0, bw: 0 }, zeilen = '';
  anlagen.forEach(function (an) {
    var aJahr = parseInt(String(an.anschaffungsdatum || '').slice(0, 4), 10);
    if (aJahr && jahr < aJahr) return;                 // noch nicht im Bestand
    var abJ = abgangsJahr(an);
    if (abJ && jahr > abJ) return;                     // bereits abgegangen
    var ak = Berechnung.num(an.anschaffungskosten);
    var kumA = afaKumuliert(an, jahr - 1);
    var zJ = afaImJahr(an, jahr);
    var afa = Berechnung.cent(zJ.afa + (zJ.teilwert || 0));
    var istAbgang = abJ === jahr;
    var abg = istAbgang ? ak : 0;
    var kumE = istAbgang ? 0 : afaKumuliert(an, jahr);
    var bw = istAbgang ? 0 : zJ.buchwert;
    t.ak += ak; t.kumA += kumA; t.abg += abg; t.afa += afa; t.kumE += kumE; t.bw += bw;
    zeilen += '<tr><td>' + esc(an.bezeichnung || '') + (istAbgang ? ' · Abgang' : '') + '</td>' +
      '<td class="rechts mono">' + geld(ak) + '</td>' +
      '<td class="rechts mono">' + geld(kumA) + '</td>' +
      '<td class="rechts mono">' + (abg ? geld(abg) : '–') + '</td>' +
      '<td class="rechts mono">' + geld(afa) + '</td>' +
      '<td class="rechts mono">' + geld(kumE) + '</td>' +
      '<td class="rechts mono">' + geld(bw) + '</td></tr>';
  });
  if (!zeilen) return '<div class="karte-hint">Im Jahr ' + jahr + ' kein Anlagegut im Bestand.</div>';
  return '<table class="liste" style="margin-top:10px"><thead><tr><th>Anlagegut</th>' +
    '<th class="rechts">Anschaffungskosten</th><th class="rechts">kum. AfA Anfang</th>' +
    '<th class="rechts">Abgang (AK)</th><th class="rechts">Abschreibung ' + jahr + '</th>' +
    '<th class="rechts">kum. AfA Ende</th><th class="rechts">Buchwert Ende</th>' +
    '</tr></thead><tbody>' + zeilen +
    '<tr class="zeile-summe"><td>Summe</td>' +
    '<td class="rechts mono">' + geld(t.ak) + '</td>' +
    '<td class="rechts mono">' + geld(t.kumA) + '</td>' +
    '<td class="rechts mono">' + geld(t.abg) + '</td>' +
    '<td class="rechts mono">' + geld(t.afa) + '</td>' +
    '<td class="rechts mono">' + geld(t.kumE) + '</td>' +
    '<td class="rechts mono">' + geld(t.bw) + '</td></tr></tbody></table>';
}
/* Erzeugt die AfA-Buchungen des Geschäftsjahres in einem Jahresabschluss. */
function afaBuchungenErzeugen(jaId, m) {
  Store.ladeAbschluss(jaId).then(function (ja) {
    if (!ja) { alert('Jahresabschluss konnte nicht geladen werden.'); return; }
    var jahr = parseInt(String(ja.gjBis || ja.stichtag || '').slice(0, 4), 10);
    if (!jahr) { alert('Der Jahresabschluss hat kein Geschäftsjahr.'); return; }
    var anlagen = (S.unternehmen && S.unternehmen.anlagen) || [];
    ja.buchungen = ja.buchungen || [];
    ja.protokoll = ja.protokoll || [];
    var neu = 0, stamp = Date.now();
    function buchung(b) {
      if (ja.buchungen.some(function (x) { return x.afaQuelle === b.afaQuelle; })) return;
      b.id = 'B-AfA-' + stamp + '-' + ja.buchungen.length;
      b.datum = ja.gjBis || ja.stichtag;
      ja.buchungen.push(b);
      neu++;
    }
    anlagen.forEach(function (an, i) {
      var key = an.id || ('idx' + i);
      var z = afaImJahr(an, jahr);
      var afaGes = Berechnung.cent(z.afa + (z.teilwert || 0));
      if (afaGes > 0) {
        buchung({ betrag: afaGes, soll: afaKontoZu(an.konto), haben: an.konto,
          text: 'Abschreibung ' + (an.bezeichnung || an.konto || '') + ' ' + jahr +
            (z.teilwert > 0 ? ' (inkl. Teilwertabschreibung)' : ''),
          afaQuelle: key + ':' + jahr });
      }
      // Abgang: Restbuchwert ausbuchen, Erlös vereinnahmen, Ergebnis ausweisen
      if (abgangsJahr(an) === jahr) {
        var R = restbuchwertAbgang(an);
        var E = Berechnung.cent(an.abgangErloes);
        var minER = Math.min(E, R);
        if (minER > 0) {
          buchung({ betrag: minER, soll: '1800', haben: an.konto,
            text: 'Anlagenabgang ' + (an.bezeichnung || '') + ' — Buchwert/Erlös',
            afaQuelle: key + ':abgang-bw:' + jahr });
        }
        if (E > R) {
          buchung({ betrag: Berechnung.cent(E - R), soll: '1800', haben: '4900',
            text: 'Gewinn aus Anlagenabgang ' + (an.bezeichnung || ''),
            afaQuelle: key + ':abgang-gewinn:' + jahr });
        } else if (R > E) {
          buchung({ betrag: Berechnung.cent(R - E), soll: '6900', haben: an.konto,
            text: 'Verlust aus Anlagenabgang ' + (an.bezeichnung || ''),
            afaQuelle: key + ':abgang-verlust:' + jahr });
        }
      }
    });
    if (!neu) {
      alert('Keine neuen Anlagen-Buchungen für ' + jahr + ' — entweder nichts ' +
        'abzuschreiben/kein Abgang in diesem Jahr oder bereits gebucht.');
      return;
    }
    ja.protokoll.push({ zeit: new Date().toISOString(),
      text: neu + ' Anlagen-Buchung(en) (AfA/Abgang) aus dem Anlagenverzeichnis übernommen' });
    Store.speichereAbschluss(ja).then(function (g) {
      if (g && !g.fehler && S.aktiv && S.aktiv.id === ja.id) S.aktiv = g;
      hinweisToast(neu + ' Anlagen-Buchung(en) im Jahresabschluss erzeugt. Dort „Salden ' +
        'übernehmen" überträgt sie in Bilanz und GuV.');
    });
  });
}
/* Dialog: Abgang (Verkauf/Verschrottung) und Teilwertabschreibung erfassen. */
function dialogAnlageSonderfall(i) {
  var u = S.unternehmen;
  var an = u && u.anlagen && u.anlagen[i];
  if (!an) return;
  var html = '<h3>Abgang / Teilwertabschreibung</h3>' +
    '<p class="karte-hint">' + esc(an.bezeichnung || 'Anlagegut') + '</p>' +
    '<div class="box box-info"><b>Abgang</b>Verkauf oder Verschrottung. Der AfA-Plan ' +
    'endet im Abgangsjahr (zeitanteilig); die Abgangsbuchungen entstehen anschließend ' +
    'über „AfA-Buchungen übernehmen".</div>' +
    '<div class="gitter g2">' +
    feldWrap('Abgangsdatum', 'leer = kein Abgang',
      '<input type="date" id="asAbDatum" value="' + esc(an.abgangDatum || '') + '">') +
    feldWrap('Verkaufserlös (EUR, netto)', '0 bei Verschrottung',
      '<input class="zahl" type="text" inputmode="decimal" id="asAbErloes" value="' +
      eingabeWert(an.abgangErloes) + '">') +
    '</div>' +
    '<div class="box box-info" style="margin-top:12px"><b>Teilwertabschreibung</b>' +
    'Außerplanmäßige Abschreibung auf einen voraussichtlich dauerhaft niedrigeren Wert ' +
    '(§ 253 Abs. 3 Satz 5 HGB) — zusätzlich zur planmäßigen AfA.</div>' +
    '<div class="gitter g2">' +
    feldWrap('Datum der Teilwertabschreibung', 'leer = keine',
      '<input type="date" id="asTwDatum" value="' + esc(an.teilwertDatum || '') + '">') +
    feldWrap('Betrag (EUR)', '',
      '<input class="zahl" type="text" inputmode="decimal" id="asTwBetrag" value="' +
      eingabeWert(an.teilwertBetrag) + '">') +
    '</div>' +
    '<div class="btn-reihe" style="margin-top:16px">' +
    '<button class="btn btn-pri" id="asOk">Speichern</button>' +
    '<button class="btn" id="asAbbruch">Abbrechen</button></div>';
  dialog(html);
  document.getElementById('asAbbruch').onclick = dialogZu;
  document.getElementById('asOk').onclick = function () {
    var abD = document.getElementById('asAbDatum').value;
    var twD = document.getElementById('asTwDatum').value;
    an.abgangDatum = abD || '';
    an.abgangErloes = abD ? Berechnung.num(document.getElementById('asAbErloes').value) : 0;
    an.teilwertDatum = twD || '';
    an.teilwertBetrag = twD ? Berechnung.num(document.getElementById('asTwBetrag').value) : 0;
    Store.speichereUnternehmen(u).then(function (g) {
      if (g && !g.fehler) S.unternehmen = g;
      dialogZu();
      hinweisToast('Anlagegut aktualisiert.');
      setView('anlagen');
    });
  };
}
function renderAnlagen(m) {
  if (!S.unternehmen) { setView('stammdaten'); return; }
  var u = S.unternehmen;
  if (!Array.isArray(u.anlagen)) u.anlagen = [];
  var anlagen = u.anlagen;
  var jahrJetzt = new Date().getFullYear();

  var html = '<div class="kopf"><h1>Anlagenverzeichnis &amp; AfA</h1>' +
    '<p>Anlagegüter mit linearer oder degressiver Abschreibung. Aus dem Verzeichnis ' +
    'entstehen Anlagenspiegel und AfA-Buchungen.</p></div>';
  html += '<div class="box box-info"><b>Abschreibung</b>Anlagegüter werden über ihre ' +
    'Nutzungsdauer abgeschrieben (AfA). Die <b>lineare</b> AfA verteilt die Anschaffungs' +
    'kosten gleichmäßig; die <b>degressive</b> AfA (bewegliche Wirtschaftsgüter, ' +
    'Anschaffung 01.07.2025–31.12.2027) schreibt anfangs mehr ab — höchstens das ' +
    'Dreifache der linearen, gedeckelt auf 30 %. Das erste Jahr wird monatsgenau ' +
    'gerechnet (§ 7 EStG).</div>';

  SKR04.setEigene((S.unternehmen && S.unternehmen.eigeneKonten) || []);
  var kontoOpt = SKR04.alleKonten().filter(function (k) {
    return /^0/.test(k.nr) && (k.pos === 'A.I' || k.pos === 'A.II');
  }).map(function (k) {
    return '<option value="' + k.nr + '">' + k.nr + ' &ndash; ' + esc(k.name) + '</option>';
  }).join('');
  html += '<div class="karte"><h2>Anlagegut erfassen</h2><div class="gitter g3">' +
    feldWrap('Bezeichnung', '', '<input id="anBez">') +
    feldWrap('Anlagekonto (SKR04)', '', '<select id="anKonto">' + kontoOpt + '</select>') +
    feldWrap('Anschaffungsdatum', '', '<input type="date" id="anDatum">') +
    feldWrap('Anschaffungskosten (EUR, netto)', '',
      '<input class="zahl" type="text" inputmode="decimal" id="anAK">') +
    feldWrap('Nutzungsdauer (Jahre)', '', '<input type="number" id="anND" min="1" value="3">') +
    feldWrap('AfA-Methode', '', '<select id="anMethode">' +
      '<option value="linear">linear</option>' +
      '<option value="degressiv">degressiv</option></select>') +
    '</div><div class="btn-reihe"><button class="btn btn-pri" id="anAdd">' +
    'Anlagegut hinzufügen</button></div></div>';

  html += '<div class="karte"><div class="karte-kopf"><div><h2>Anlagegüter</h2>' +
    '<div class="karte-hint">' + anlagen.length + ' Anlagegut(-güter)' +
    (anlagen.length ? ' &middot; Buchwerte zum Jahresende ' + jahrJetzt : '') +
    '</div></div></div>';
  if (!anlagen.length) {
    html += '<div class="karte-hint">Noch keine Anlagegüter erfasst.</div>';
  } else {
    html += '<table class="liste"><thead><tr><th>Bezeichnung</th><th>Konto</th>' +
      '<th>Anschaffung</th><th class="rechts">AK</th><th>ND</th><th>Methode</th>' +
      '<th class="rechts">Buchwert</th><th></th></tr></thead><tbody>';
    anlagen.forEach(function (an, i) {
      var abJ = abgangsJahr(an);
      html += '<tr><td>' + esc(an.bezeichnung || '') +
        (abJ ? ' <span class="tag tag-eb">Abgang ' + datumDe(an.abgangDatum) + '</span>' : '') +
        (an.teilwertBetrag ? ' <span class="tag tag-entwurf">Teilwert-AfA</span>' : '') + '</td>' +
        '<td class="mono">' + esc(an.konto || '') + '</td>' +
        '<td class="mono">' + datumDe(an.anschaffungsdatum) + '</td>' +
        '<td class="rechts mono">' + geld(an.anschaffungskosten) + '</td>' +
        '<td class="mono">' + esc(an.nutzungsdauer) + ' J.</td>' +
        '<td>' + (an.methode === 'degressiv' ? 'degressiv' : 'linear') + '</td>' +
        '<td class="rechts mono">' + geld(afaImJahr(an, jahrJetzt).buchwert) + '</td>' +
        '<td class="rechts"><span class="btn btn-sm" data-verlauf="' + i + '">Verlauf</span> ' +
        '<span class="btn btn-sm" data-ansond="' + i + '">Abgang/Teilwert</span> ' +
        '<span class="btn btn-sm btn-gefahr" data-andel="' + i + '">löschen</span></td></tr>';
      html += '<tr id="anVerlauf' + i + '" style="display:none"><td colspan="8">' +
        afaVerlaufHtml(an) + '</td></tr>';
    });
    html += '</tbody></table>';
  }
  html += '</div>';

  html += '<div class="karte"><h2>Anlagenspiegel <span class="reg">&middot; § 284 Abs. 3 HGB' +
    '</span></h2><div class="gitter g3">' +
    feldWrap('Geschäftsjahr', '', '<input type="number" id="anSpiegelJahr" value="' +
      jahrJetzt + '">') + '</div><div id="anSpiegel"></div></div>';

  var jas = S.abschluesse.filter(function (x) { return x.art === 'JAHRESABSCHLUSS'; });
  html += '<div class="karte"><h2>AfA-Buchungen übernehmen</h2>' +
    '<div class="karte-hint">Erzeugt für jedes Anlagegut die AfA-Buchung des ' +
    'Geschäftsjahres im Buchungsjournal des gewählten Jahresabschlusses (Soll ' +
    'Abschreibungskonto / Haben Anlagekonto). Anschließend dort „Salden übernehmen".</div>';
  if (!jas.length) {
    html += '<div class="karte-hint">Noch kein Jahresabschluss vorhanden.</div>';
  } else {
    html += '<div class="gitter g2">' +
      feldWrap('Jahresabschluss', '', '<select id="anJa">' + jas.map(function (x) {
        return '<option value="' + esc(x.id) + '">' + esc(x.bezeichnung) + '</option>';
      }).join('') + '</select>') +
      '<div style="display:flex;align-items:flex-end"><button class="btn btn-pri" ' +
      'id="anAfaBuchen">AfA-Buchungen erzeugen</button></div></div>';
  }
  html += '</div>';

  m.innerHTML = html;

  m.querySelector('#anAdd').onclick = function () {
    var bez = document.getElementById('anBez').value.trim();
    var ak = Berechnung.num(document.getElementById('anAK').value);
    var datum = document.getElementById('anDatum').value;
    if (!bez) { alert('Bitte eine Bezeichnung eingeben.'); return; }
    if (!ak) { alert('Bitte die Anschaffungskosten eingeben.'); return; }
    if (!datum) { alert('Bitte das Anschaffungsdatum eingeben.'); return; }
    anlagen.push({
      id: 'A-' + Date.now(), bezeichnung: bez,
      konto: document.getElementById('anKonto').value,
      anschaffungsdatum: datum, anschaffungskosten: ak,
      nutzungsdauer: parseInt(document.getElementById('anND').value, 10) || 1,
      methode: document.getElementById('anMethode').value
    });
    Store.speichereUnternehmen(u).then(function (g) {
      if (g && !g.fehler) S.unternehmen = g;
      hinweisToast('Anlagegut hinzugefügt.');
      renderAnlagen(m);
    });
  };
  m.querySelectorAll('[data-verlauf]').forEach(function (el) {
    el.onclick = function () {
      var z = document.getElementById('anVerlauf' + el.dataset.verlauf);
      if (z) z.style.display = z.style.display === 'none' ? '' : 'none';
    };
  });
  m.querySelectorAll('[data-ansond]').forEach(function (el) {
    el.onclick = function () { dialogAnlageSonderfall(parseInt(el.dataset.ansond, 10)); };
  });
  m.querySelectorAll('[data-andel]').forEach(function (el) {
    el.onclick = function () {
      if (!confirm('Anlagegut löschen?')) return;
      anlagen.splice(parseInt(el.dataset.andel, 10), 1);
      Store.speichereUnternehmen(u).then(function (g) {
        if (g && !g.fehler) S.unternehmen = g;
        renderAnlagen(m);
      });
    };
  });
  var sj = m.querySelector('#anSpiegelJahr');
  function zeigeSpiegel() {
    document.getElementById('anSpiegel').innerHTML =
      anlagenspiegelHtml(parseInt(sj.value, 10) || jahrJetzt);
  }
  sj.addEventListener('input', zeigeSpiegel);
  zeigeSpiegel();
  var ab = m.querySelector('#anAfaBuchen');
  if (ab) ab.onclick = function () {
    afaBuchungenErzeugen(m.querySelector('#anJa').value, m);
  };
}

/* ===========================================================================
 * GoBD-VERFAHRENSDOKUMENTATION
 * ---------------------------------------------------------------------------
 * Geführter Fragebogen: die unternehmensspezifischen Angaben werden erfasst,
 * der Rest ist vorformuliert. Ergebnis ist ein druckbares Dokument.
 * ========================================================================= */
function verfahrensDok(u) {
  var v = u.verfahrensdoku || {};
  function f(key, fallback) { return esc(v[key] || fallback || '—'); }
  var h = '<h1>' + esc(u.name || 'Unternehmen') + '</h1>';
  h += '<div class="dok-sub">' + esc((u.plz || '') + ' ' + (u.ort || '')) +
    (u.hrNummer ? ' &middot; ' + esc(u.hrNummer) : '') + '</div>';
  h += '<h1 style="margin-top:14px">Verfahrensdokumentation</h1>';
  h += '<div class="dok-sub">zur ordnungsmäßigen Buchführung nach den GoBD' +
    ' &middot; Stand ' + datumDe(new Date().toISOString().slice(0, 10)) + '</div>';
  h += '<h2>1. Allgemeines</h2><p>Diese Verfahrensdokumentation beschreibt das ' +
    'Verfahren der Buchführung und Belegverarbeitung der ' +
    esc(u.name || 'Gesellschaft') + ' nach den Grundsätzen zur ordnungsmäßigen ' +
    'Führung und Aufbewahrung von Büchern, Aufzeichnungen und Unterlagen in ' +
    'elektronischer Form sowie zum Datenzugriff (GoBD).</p>';
  h += '<h2>2. Belegwesen</h2>' +
    '<p><b>Verantwortlich für Belegerfassung und Buchführung:</b> ' +
    f('verantwortlich') + '</p>' +
    '<p><b>Erfassung und Behandlung der Belege:</b> ' +
    f('belegerfassung', 'Eingehende und ausgehende Belege werden zeitnah und ' +
      'vollständig erfasst und mit den Buchungen verknüpft.') + '</p>' +
    '<p><b>Ablage der Belege:</b> ' + f('belegablage') + '</p>';
  h += '<h2>3. Buchführung</h2>' +
    '<p><b>Eingesetzte Software:</b> ' + f('software', 'OpenBilanz') + '</p>' +
    '<p><b>Kontenrahmen:</b> ' + f('kontenrahmen', 'SKR04') + '</p>' +
    '<p>Die Buchungssätze werden im Buchungsjournal erfasst. Nach Abschluss ' +
    'eines Zeitraums werden die Buchungen <b>festgeschrieben</b>; festgeschriebene ' +
    'Buchungen sind unveränderlich und nicht mehr löschbar. Korrekturen erfolgen ' +
    'ausschließlich über <b>Stornobuchungen</b>; jede Festschreibung und jeder ' +
    'Storno wird im Änderungsprotokoll vermerkt (§ 146 Abs. 4 AO).</p>';
  h += '<h2>4. Datensicherung und IT</h2>' +
    '<p><b>Datensicherung — Ort und Rhythmus:</b> ' + f('datensicherung') + '</p>' +
    '<p>Die Daten werden lokal gehalten; eine vollständige Sicherungsdatei wird ' +
    'exportiert und an einem getrennten Ort aufbewahrt.</p>';
  h += '<h2>5. Aufbewahrung</h2>' +
    '<p><b>Aufbewahrungsort der Unterlagen:</b> ' + f('aufbewahrungsort') + '</p>' +
    '<p>Es gelten die gesetzlichen Aufbewahrungsfristen: 10 Jahre für ' +
    'Jahresabschlüsse, Eröffnungsbilanzen und Inventare, 8 Jahre für ' +
    'Buchungsbelege, 6 Jahre für Handels- und Geschäftsbriefe (§ 257 HGB, ' +
    '§ 147 AO).</p>';
  h += '<h2>6. Internes Kontrollsystem</h2><p>' +
    f('iks', 'Die erfassten Buchungen werden auf Vollständigkeit und Richtigkeit ' +
      'geprüft; die Bilanzgleichung wird laufend kontrolliert.') + '</p>';
  h += '<div class="dok-fuss">Erstellt mit OpenBilanz. Die Verfahrens' +
    'dokumentation ist bei Verfahrensänderungen fortzuschreiben.</div>';
  return h;
}
function renderVerfahrensdoku(m) {
  if (!S.unternehmen) { setView('stammdaten'); return; }
  var u = S.unternehmen;
  u.verfahrensdoku = u.verfahrensdoku || {};
  var v = u.verfahrensdoku;
  function fld(key, label, sub, typ) {
    var val = v[key] || '';
    if (typ === 'area') {
      return feldWrap(label, sub, '<textarea data-vd="' + key + '">' + esc(val) +
        '</textarea>');
    }
    return feldWrap(label, sub, '<input data-vd="' + key + '" value="' + esc(val) + '">');
  }
  var html = '<div class="kopf no-print"><h1>Verfahrensdokumentation</h1>' +
    '<p>Geführter Fragebogen für die GoBD-Verfahrensdokumentation.</p></div>';
  html += '<div class="box box-info no-print"><b>GoBD</b>Die GoBD verlangen eine ' +
    'Verfahrensdokumentation, die das Buchführungs- und Belegverfahren ' +
    'nachvollziehbar beschreibt. Die folgenden Angaben füllen die ' +
    'unternehmensspezifischen Teile; der Rest ist vorformuliert.</div>';
  html += '<div class="karte no-print"><h2>Angaben</h2><div class="gitter g2">' +
    fld('verantwortlich', 'Verantwortlich für Belegerfassung und Buchführung',
      'z. B. die Geschäftsführung') +
    fld('belegablage', 'Ablageort der Belege', 'z. B. Ordner, DMS, Cloud') +
    fld('software', 'Eingesetzte Software', 'Standard: OpenBilanz') +
    fld('kontenrahmen', 'Kontenrahmen', 'SKR04 oder SKR03') +
    fld('datensicherung', 'Datensicherung — Ort und Rhythmus',
      'z. B. .obz-Datei wöchentlich auf externe Platte') +
    fld('aufbewahrungsort', 'Aufbewahrungsort der Unterlagen', '') +
    '</div><div class="gitter" style="margin-top:12px">' +
    fld('belegerfassung', 'Erfassung und Behandlung der Belege', '', 'area') +
    fld('iks', 'Internes Kontrollsystem', '', 'area') +
    '</div><div class="btn-reihe"><button class="btn btn-pri" id="vdSpeichern">' +
    'Speichern &amp; aktualisieren</button></div></div>';
  html += '<div class="btn-reihe no-print"><button class="btn btn-pri" id="vdDruck">' +
    'Drucken / als PDF speichern</button></div>';
  html += '<div class="dok">' + verfahrensDok(u) + '</div>';
  m.innerHTML = html;
  m.querySelector('#vdSpeichern').onclick = function () {
    m.querySelectorAll('[data-vd]').forEach(function (el) { v[el.dataset.vd] = el.value; });
    Store.speichereUnternehmen(u).then(function (g) {
      if (g && !g.fehler) S.unternehmen = g;
      hinweisToast('Verfahrensdokumentation gespeichert.');
      renderVerfahrensdoku(m);
    });
  };
  m.querySelector('#vdDruck').onclick = function () { window.print(); };
}

/* ===========================================================================
 * BACKUP / EXPORT / IMPORT  (nur Website-Modus)
 * ---------------------------------------------------------------------------
 * Beim Speichern wird die IndexedDB beschrieben; ist eine Sicherungsdatei
 * bekannt, wird diese zusätzlich lautlos aktualisiert. So lässt sich der Stand
 * jederzeit auf ein anderes Gerät / in einen anderen Browser übernehmen.
 * Die .obz-Datei ist das einzige verlässliche Backup.
 * ========================================================================= */
function initBackupUI() {
  var leiste = document.getElementById('backupLeiste');
  var hinweis = document.getElementById('datenHinweis');
  if (!Store.unterstuetztExport) { if (leiste) leiste.hidden = true; return; }
  if (hinweis) hinweis.hidden = true;
  if (!leiste) return;
  leiste.hidden = false;
  leiste.innerHTML =
    '<div class="backup-status" id="backupStatus">&ndash;</div>' +
    '<div class="backup-btns">' +
    '<button class="btn-mini" id="btnSichern">Sichern</button>' +
    '<button class="btn-mini" id="btnImport">Backup öffnen</button></div>';
  document.getElementById('btnSichern').onclick = function () {
    if (stammdatenGeaendert) return hinweisToast('Bitte speichere zuerst die Unternehmensdaten.');
    mitSpeichern(exportiereBackup);
  };
  document.getElementById('btnImport').onclick = function () {
    if (stammdatenGeaendert || abschlussGeaendert) return hinweisToast('Bitte speichere zuerst deine Änderungen.');
    importiereBackup();
  };
  // Passwort und Dateizugriff bleiben gemeinsam auf diese Sitzung begrenzt.
  // Sonst könnte ein Neuladen eine verschlüsselte Sicherung unverschlüsselt überschreiben.
  aktualisiereBackup();
}

/* Aktualisiert die Backup-Anzeige in der Seitenleiste. */
function aktualisiereBackup() {
  if (!Store.unterstuetztExport) return Promise.resolve();
  return Store.backupStatus().then(function (b) {
    var el = document.getElementById('backupStatus');
    if (!el) return;
    if (b.aenderungen > 0) {
      el.className = 'backup-status offen';
      el.textContent = '● ' + b.aenderungen + ' ungesicherte Änderung' +
        (b.aenderungen === 1 ? '' : 'en');
    } else if (b.exportiertAm) {
      el.className = 'backup-status gut';
      el.textContent = '✓ Gesichert am ' + datumDe(b.exportiertAm.slice(0, 10));
    } else {
      el.className = 'backup-status';
      el.textContent = 'Noch kein Backup erstellt';
    }
  });
}

/* Nach jedem Speichern: Persistenz anfordern, bekannte Datei lautlos
 * aktualisieren, Anzeige nachführen. */
function nachSpeichern() {
  if (!Store.unterstuetztExport) return Promise.resolve();
  persistAnfordern();
  if (BackupHandle && FileIO.unterstuetztPicker) {
    return schreibeBackup(BackupHandle).then(aktualisiereBackup, function (e) {
      fehlerToast('Backup konnte nicht aktualisiert werden. ' + (e.message || e));
      return aktualisiereBackup();
    });
  }
  return aktualisiereBackup();
}

var persistGeprueft = false;
function persistAnfordern() {
  if (persistGeprueft || !navigator.storage || !navigator.storage.persist) return;
  persistGeprueft = true;
  navigator.storage.persisted().then(function (schon) {
    if (!schon) navigator.storage.persist();
  });
}

/* Erzeugt die .obz-Bytes und schreibt sie (handle bekannt -> lautlos). */
var backupWarteschlange=Promise.resolve();
function schreibeBackup(handle) {
  function ausfuehren(){return schreibeAktuellenStand(handle);}
  if(navigator.locks&&navigator.locks.request)return navigator.locks.request('openbilanz-backup',ausfuehren);
  var lauf=backupWarteschlange.then(ausfuehren,ausfuehren);
  backupWarteschlange=lauf.catch(function(){});
  return lauf;
}
function schreibeAktuellenStand(handle) {
  var stand;
  return Store.leseSnapshot().then(function (snap) {
    stand=snap.stand;
    return OBZ.packen(snap, SitzungsPasswort);
  }).then(function (bytes) {
    return FileIO.exportieren(bytes, 'openbilanz-backup.obz', handle);
  }).then(function (neuHandle) {
    if (!neuHandle) return false;
    BackupHandle = neuHandle;
    return Store.markiereExport(stand).then(function(){return true;});
  });
}

/* Explizites Sichern über den Knopf in der Seitenleiste. */
function exportiereBackup() {
  if (BackupHandle) {
    schreibeBackup(BackupHandle).then(function (ok) {
      aktualisiereBackup(); hinweisToast(ok ? 'Backup gespeichert.' : 'Download gestartet. Bitte Datei prüfen.');
    }, fehlerToast);
    return;
  }
  dialogBackupPasswort(function (pw) {
    SitzungsPasswort = pw || null;
    schreibeBackup(null).then(function (ok) {
      aktualisiereBackup(); hinweisToast(ok ? 'Backup gespeichert.' : 'Download gestartet. Bitte Datei prüfen.');
    }, fehlerToast);
  });
}

/* Backup-Datei einlesen und übernehmen (ersetzt den aktuellen Stand). */
function importiereBackup() {
  var dateiPromise;
  try { dateiPromise = FileIO.importieren(); }
  catch (e) { fehlerToast(e); return; }
  dateiPromise.then(function (buf) {
    return OBZ.entpacken(buf, function () {
      return new Promise(function (resolve) { dialogPasswortAbfrage(resolve); });
    });
  }).then(function (snapshot) {
    var v2 = MandantenMigration.migriere(snapshot);
    v2.exportiertAm = snapshot.exportiertAm;
    dialogImportBestaetigen(v2, function () {
      Store.schreibeSnapshot(snapshot).then(function () {
        return Store.setMeta('fileHandle', null);   /* nicht die Quelldatei überschreiben */
      }).then(function () {
        BackupHandle = null;
        SitzungsPasswort = null;
        if (!v2.mandanten.some(function (m) { return m.id === Store.getMandant(); })) {
          Store.setMandant(v2.mandanten.length ? v2.mandanten[0].id : 'standard');
        }
        hinweisToast('Backup importiert.');
        boot();
      }).catch(fehlerToast);
    });
  }).catch(fehlerToast);
}

/* ---- Backup-Dialoge ---------------------------------------------------- */
function dialogBackupPasswort(weiter) {
  dialog('<h3>Backup speichern</h3>' +
    '<p class="karte-hint">Die Sicherungsdatei (.obz) kann optional mit einem ' +
    'Passwort geschützt werden. Ohne Passwort wird sie als lesbares JSON ' +
    'gespeichert. Nach einem Neuladen wählst du Datei und Passwort erneut.</p>' +
    feldWrap('Passwort', 'optional',
      '<input type="password" id="bpPw" autocomplete="new-password">') +
    '<div class="box box-warn"><b>Hinweis</b>Ein vergessenes Passwort kann nicht ' +
    'wiederhergestellt werden.</div>' +
    '<div class="btn-reihe"><button class="btn btn-pri" id="bpOk">Datei wählen &amp; sichern</button>' +
    '<button class="btn" id="bpAb">Abbrechen</button></div>');
  document.getElementById('bpAb').onclick = dialogZu;
  document.getElementById('bpOk').onclick = function () {
    var pw = document.getElementById('bpPw').value;
    dialogZu();
    weiter(pw);
  };
}
function dialogPasswortAbfrage(weiter) {
  dialog('<h3>Passwort erforderlich</h3>' +
    '<p class="karte-hint">Diese Sicherung ist verschlüsselt.</p>' +
    feldWrap('Passwort', '',
      '<input type="password" id="paPw" autocomplete="current-password">') +
    '<div class="btn-reihe"><button class="btn btn-pri" id="paOk">Entschlüsseln</button>' +
    '<button class="btn" id="paAb">Abbrechen</button></div>');
  document.getElementById('paAb').onclick = function () { dialogZu(); weiter(''); };
  document.getElementById('paOk').onclick = function () {
    var pw = document.getElementById('paPw').value;
    dialogZu();
    weiter(pw);
  };
}
function dialogImportBestaetigen(snapshot, weiter) {
  var luecken = Pruefkette.pruefeImport(snapshot);
  var anz = (snapshot.abschluesse || []).length;
  /* v1-Sicherung: unternehmen = Objekt; v2 (mandantenfähig): Array je Mandant. */
  var uref = Array.isArray(snapshot.unternehmen) ? snapshot.unternehmen[0] : snapshot.unternehmen;
  var firma = (uref && uref.name) || 'ohne Firmenname';
  var mAnz = Array.isArray(snapshot.mandanten) ? snapshot.mandanten.length : 0;
  var datum = snapshot.exportiertAm ? datumDe(snapshot.exportiertAm.slice(0, 10)) : 'unbekannt';
  dialog('<h3>Backup importieren</h3>' +
    '<p>Sicherung vom <b>' + esc(datum) + '</b> &ndash; ' + esc(firma) + ', ' +
    anz + (anz === 1 ? ' Abschluss' : ' Abschlüsse') +
    (mAnz > 1 ? ' aus ' + mAnz + ' Mandanten' : '') + '.</p>' +
    (luecken ? '<div class="box box-warn">' + luecken + ' festgeschriebene Buchung(en) ohne Prüfwert. Ursprungsnachweis fehlt.</div>' : '') +
    '<div class="box box-warn"><b>Achtung</b>Der Import ersetzt alle aktuell in ' +
    'diesem Browser gespeicherten Daten.</div>' +
    '<div class="btn-reihe"><button class="btn btn-pri" id="ibOk">Importieren</button>' +
    '<button class="btn" id="ibAb">Abbrechen</button></div>');
  document.getElementById('ibAb').onclick = dialogZu;
  document.getElementById('ibOk').onclick = function () { dialogZu(); weiter(); };
}

/* Roter Hinweis-Toast für Fehler (ignoriert abgebrochene Dateiauswahl). */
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

/* ---- Los ---------------------------------------------------------------- */
/* Sicherheitsnetz: jede NICHT abgefangene Promise-Ablehnung (IndexedDB-Quota/
 * Blockade beim Laden/Speichern, Snapshot-Import, XBRL-Erzeugung, AfA-/Eröffnungs-
 * übernahme) sichtbar machen, statt sie still scheitern zu lassen. Bei
 * Buchführungsdaten darf ein Fehler nie lautlos bleiben. */
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', function (ev) {
    fehlerToast(ev && ev.reason);
  });
}
document.getElementById('ungespeichert').onclick = function () { speichereStill(); };
function merkeAenderung(e) {
  if (e.target.matches('[data-pfad],[data-pos],[data-st],[data-assi-feld],#ksBrutto,#ksDatum')) {
    abschlussGeaendert = true;
  }
}
document.getElementById('main').addEventListener('input', merkeAenderung, true);
document.getElementById('main').addEventListener('change', merkeAenderung, true);
Store = new URLSearchParams(location.search).has('beispiel') ? beispielSpeicher() : StoreAdapter.waehle();
if (Store.beispiel) {
  document.getElementById('beispielHinweis').hidden = false;
  document.getElementById('beenden').onclick = function () { location.replace(location.pathname); };
  document.getElementById('datenHinweis').textContent = 'Beispiel · nur im Arbeitsspeicher';
}
installRahmen();
installTastatur();
installMausrad();
window.addEventListener('beforeunload', function (e) {
  if (speicherungLaeuft || abschlussGeaendert || stammdatenGeaendert) { e.preventDefault(); e.returnValue = true; }
});
boot();
