/* Navigation, Übersicht und Werkzeuge. Die Fachlogik bleibt in shared/. */
'use strict';

function symbol(name) {
  var pfade = {
    druck: 'M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6z',
    rechnung: 'M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6m-6 4h6',
    diagramm: 'M4 3v18h17M8 16v-4m5 4V6m5 10V9',
    prozent: 'M5 19 19 5M9 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M20 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
    export: 'M4 14v6h16v-6M12 15V3m-5 5 5-5 5 5',
    start: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    abschluss: 'M5 3h10l4 4v14H5z M14 3v5h5 M9 17v-3m3 3v-6m3 6v-4',
    neu: 'M12 5v14M5 12h14',
    stammdaten: 'M2 21h20M5 21V4h10v17M15 10h5v11M9 8h2m-2 4h2m-2 4h2',
    kunden: 'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 3a4 4 0 0 1 0 8m1 3a6 6 0 0 1 5 6',
    anlagen: 'M12 2l9 5v10l-9 5-9-5V7z M3 7l9 5 9-5m-9 5v10M7 5l9 5',
    verfahrensdoku: 'M4 5h6l2 3h9v12H4z M8 12h9m-9 4h6',
    fristen: 'M3 5h18v16H3z M3 10h18M8 3v4m8-4v4M8 14h1m3 0h1m3 0h1m-9 3h1m3 0h1',
    hilfe: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 4 3q-1 0-1 2m0 3h.01',
    glossar: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
    beschluesse: 'M6 3h12v18H6z M9 8h6m-6 4h6m-6 4h3',
    fx: 'M3 7h17l-4-4M21 17H4l4 4',
    suche: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
    pfeil: 'M4 12h16m-6-6 6 6-6 6',
    sicher: 'M12 2l8 3v6q0 7-8 11-8-4-8-11V5z M8 12l3 3 5-6',
    journal: 'M5 3h15v18H5z M3 7h4m-4 5h4m-4 5h4m4-10h5m-5 5h5m-5 5h3',
    zeit: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
    menu: 'M3 6h18M3 12h18M3 18h18'
  };
  return '<svg class="symbol" aria-hidden="true" viewBox="0 0 24 24"><path d="' + pfade[name] + '"/></svg>';
}

function menue(offen) {
  var knopf = document.getElementById('menue');
  knopf.setAttribute('aria-expanded', String(offen));
  document.getElementById('sidebar').classList.toggle('sichtbar', offen);
  document.getElementById('schleier').hidden = !offen;
  document.getElementById('inhalt').inert = offen;
  if (offen) document.getElementById('mandantWahl').focus();
  else if (document.activeElement.closest('.sidebar') && knopf.offsetWidth) knopf.focus();
}

function installRahmen() {
  var knopf = document.getElementById('menue');
  knopf.innerHTML = symbol('menu');
  knopf.onclick = function () { menue(true); };
  document.getElementById('schleier').onclick = document.getElementById('zu').onclick = function () { menue(false); };
  window.matchMedia('(max-width: 900px)').addEventListener('change', function () { menue(false); }, {signal});
  var suche = document.getElementById('suche');
  suche.innerHTML = symbol('suche') + '<span>Seiten und Konten suchen</span><kbd>' +
    (/Mac/.test(navigator.platform) ? '⌘ K' : 'Strg K') + '</kbd>';
  suche.onclick = oeffneCommandPalette;
  document.getElementById('modus').innerHTML = symbol('sicher') +
    Store.label;
  document.getElementById('tour').innerHTML = symbol('hilfe') + 'Kurztour';
  document.getElementById('tour').onclick = function () { zeigeOnboarding(); };
}

function fristRest(tage) {
  if (tage === 0) return 'Heute';
  if (tage === 1) return 'Morgen';
  if (tage < 0) return 'Seit ' + -tage + (tage === -1 ? ' Tag' : ' Tagen') + ' verstrichen';
  return 'In ' + tage + ' Tagen';
}

function zeichneVerlauf(box, jahre, id) {
  var a = jahre.find(function (x) { return x.id === id; }) || jahre[0];
  var namen = ['Jan','Feb','Mär','Apr','Mai','Jun','Jul','Aug','Sep','Okt','Nov','Dez'];
  var daten = Journal.verlauf(a);
  var max = Math.max.apply(null, [1].concat(daten.map(function (d) { return d.anzahl; })));
  box.innerHTML = '<div class="karte-kopf"><h2>Buchungen pro Monat</h2>' +
    (jahre.length === 1 ? '<small>' + esc(a.bezeichnung) + '</small>' :
      '<select aria-label="Zeitraum">' + jahre.map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (x === a ? ' selected' : '') + '>' +
          esc(x.bezeichnung) + '</option>';
      }).join('') + '</select>') + '</div>' +
    '<div class="legende"><span>Festgeschrieben</span><span>Offen</span></div>' +
    '<div class="monate">' + daten.map(function (d) {
      var monat = namen[Number(d.monat.slice(5))-1] || '?';
      var titel = monat + ' ' + d.monat.slice(0,4) + ' · ' + d.fest + ' festgeschrieben, ' + d.offen + ' offen';
      return '<button data-monat="' + esc(d.monat) + '" title="' + esc(titel) + '" aria-label="' + esc(titel) +
        '"' + (d.anzahl ? '' : ' disabled') + '><b>' + d.anzahl + '</b>' +
        '<i' + (d.offen ? ' class="offen"' : '') + ' style="height:' + (d.offen/max*100) + 'px"></i><i style="height:' + (d.fest/max*100) +
        'px"></i><span>' + monat + '</span></button>';
    }).join('') + '</div><button class="text-btn" id="zumJournal">' +
    (a.anzahl ? 'Gesamtes Journal öffnen' : 'Erste Buchung erfassen') + symbol('pfeil') + '</button>';
  var auswahl = box.querySelector('select');
  if (auswahl) auswahl.onchange = function () {
    zeichneVerlauf(box, jahre, auswahl.value);
    box.querySelector('select').focus();
  };
  box.querySelector('#zumJournal').onclick = function () { oeffneAbschluss(a.id, 'buchhaltung'); };
  box.querySelectorAll('[data-monat]').forEach(function (el) {
    el.onclick = async function () {
      if (!await oeffneAbschluss(a.id, 'buchhaltung')) return;
      var filter = document.getElementById('journalMonat');
      if (!filter) return;
      filter.value = el.dataset.monat;
      filter.dispatchEvent(new Event('input'));
      filter.focus({preventScroll:true});
      document.getElementById('journal').scrollIntoView();
    };
  });
}

function renderStart(m) {
  var liste = S.abschluesse.slice().sort(function (a, b) {
    return String(b.stichtag || '').localeCompare(a.stichtag || '');
  });
  var firma = S.unternehmen || {}, neu = !S.unternehmen && !liste.length;
  var aktuell = S.aktiv || liste.find(a=>a.id===Store.connected) || liste.slice().sort(function (a, b) {
    return String(b.geaendertAm || '').localeCompare(a.geaendertAm || '');
  })[0];
  var letzte = '', offen = 0, anzahl = 0;
  liste.forEach(function (a) {
    if (a.letzteBuchung > letzte) letzte = a.letzteBuchung;
    offen += a.offen || 0;
    anzahl += a.anzahl || 0;
  });
  var fristen = !neu ? Store.deadlines(firma, liste) : [];
  var grenze = new Date();
  grenze.setDate(grenze.getDate() + 30);
  var jahre = liste.filter(function (a) { return a.art === 'JAHRESABSCHLUSS'; });
  var html = '<div class="start' + (neu ? '' : ' eingerichtet') + '"><div class="willkommen"><div class="auftakt">' +
    (neu ? 'Erste Schritte' : 'Übersicht &nbsp; / &nbsp; ' + new Date().toLocaleDateString('de-DE', {day:'numeric', month:'long', year:'numeric'})) +
    '</div><h1>' + (neu ? 'Willkommen bei OpenBilanz' : esc(firma.name || 'OpenBilanz')) + '</h1><p>' +
    (neu ? 'Trage zuerst deine Unternehmensdaten ein. Danach kannst du deine Eröffnungsbilanz Schritt für Schritt erstellen.'
      : aktuell ? 'Weiter mit „' + esc(aktuell.bezeichnung || aktuell.stichtag) + '“'
      : 'Deine Stammdaten sind gespeichert. Lege jetzt die erste Bilanz an.') +
    '</p><div class="btn-reihe"><button class="btn btn-pri" id="weiter">' +
    (neu ? 'Unternehmen einrichten' : aktuell ? 'Abschluss öffnen' : 'Eröffnungsbilanz anlegen') +
    symbol('pfeil') + '</button>' +
    (neu ? '<button class="btn" id="beispiel">Mit Beispieldaten testen</button>' :
      '<button class="btn" data-neu="JAHRESABSCHLUSS">' + symbol('neu') + 'Jahresabschluss</button>') +
    '</div></div>';

  if (neu) {
    html += '<div class="einleitung"><h2>So funktioniert OpenBilanz</h2><button class="text-btn" id="startTour">' + symbol('hilfe') + 'Kurztour starten</button></div><div class="start-stufen">';
    [['stammdaten', 'Firma einrichten', 'Erfasse Stammdaten, Geschäftsjahr und Stammkapital.'],
     ['abschluss', 'Bilanz erstellen', 'Nutze den Assistenten oder erfasse deine Buchungen mit SKR04.'],
     ['sicher', 'Prüfen und exportieren', 'Prüfe die Bilanz und erstelle eine Druckansicht oder eine E-Bilanz als XML.']
    ].forEach(function (x, i) {
      html += '<div class="karte"><span class="piktogramm">' + symbol(x[0]) + '</span><h3>' +
        (i + 1) + '. ' + x[1] + '</h3><p>' + x[2] + '</p></div>';
    });
    html += '</div><div class="karte ort">' + symbol('sicher') + '<div><h3>Deine Daten</h3><p>' +
      'Die Jahresakten werden im gewählten V3-Arbeitsbereich gespeichert.</p></div></div>';
  } else {
    function zahl(icon, titel, wert, ziel) {
      return '<button class="kennzahl karte" data-ziel="' + ziel + '"><span class="piktogramm">' +
        symbol(icon) + '</span><span>' + titel + '<strong>' + wert + '</strong></span>' + symbol('pfeil') + '</button>';
    }
    html += '<div class="start-stufen">' + zahl('abschluss','Abschlüsse',liste.length,'abschluesse') +
      zahl('journal','Offene Buchungen',offen + '<small> von ' + anzahl + '</small>','offen') +
      zahl('zeit','Fristen bis ' + grenze.toLocaleDateString('de-DE'),fristen.filter(function (f) { return f.restTage <= 30; }).length,'fristen') +
      '</div><div class="start-spalten"><div>' + (jahre.length ? '<section class="karte" id="verlauf"></section>' : '') +
      '<section class="karte" id="abschluesse"><div class="karte-kopf">' +
      '<h2>Abschlüsse</h2><button class="btn btn-sm" data-neu="">' + symbol('neu') + 'Neu</button></div>' +
      '<div id="abschlussListe">';
    if (liste.length > 1) {
      html += '<div class="zeitleiste" aria-label="Abschlüsse nach Jahr">' +
        liste.slice().reverse().map(function (a) {
          return '<button class="tag tag-eb" data-oeffne="' + esc(a.id) + '" title="' + esc(a.bezeichnung) + '">' +
            (a.art === 'JAHRESABSCHLUSS' ? 'JA ' : 'EB ') + esc(String(a.stichtag || '').slice(0,4)) + '</button>';
        }).join('') + '</div>';
    }
    liste.forEach(function (a) {
      var ja = a.art === 'JAHRESABSCHLUSS', fest = a.status === 'FESTGESTELLT';
      html += '<div class="abschluss-row" data-offen="' + (a.offen || 0) + '">' +
        '<button class="abschluss-link" data-oeffne="' + esc(a.id) + '"><span class="tag ' +
        (ja ? 'tag-ja">JA' : 'tag-eb">EB') + '</span><span><b>' + esc(a.bezeichnung || a.stichtag) +
        '</b><small>' + esc(datumDe(a.stichtag)) + ' · ' + esc(klasseName(a.groessenklasse)) + '</small></span></button>' +
        '<span class="tag ' + (fest ? 'tag-fest">Festgestellt' : 'tag-entwurf">Entwurf') + '</span>' +
        (ja ? '<button class="btn btn-sm" data-journal="' + esc(a.id) + '">Journal' +
          (a.offen ? ' · ' + a.offen + ' offen' : '') + '</button>' : '') +
        (firma.loeschenAktiv && !fest && a.id !== Store.connected ? '<button class="btn btn-sm btn-gefahr" data-abdel="' + esc(a.id) + '">Löschen</button>' : '') + '</div>';
    });
    html += '</div><p id="leer"' + (liste.length ? ' hidden' : '') + '>Noch kein Abschluss angelegt.</p>' +
      '<button class="text-btn" id="alle" hidden>Alle Abschlüsse anzeigen</button></section></div>' +
      '<section class="karte"><div class="karte-kopf"><h2>Fristen</h2><button class="text-btn" data-ziel="fristen">Alle ansehen</button></div>';
    html += '<p class="karte-hint">Die Zahl oben umfasst auch verstrichene Termine. Erfasste UStVA-Abgaben im verbundenen Journal sind berücksichtigt. Andere Erledigungen bitte selbst abgleichen.</p>';
    if (!fristen.length) html += '<p>Keine Termine berechnet.</p>';
    fristen.slice(0, 4).forEach(function (f) {
      html += '<div class="frist-row"><div>' + esc(f.titel) + '</div><small class="' + f.ampel + '">' +
        esc(fristRest(f.restTage)) + ' · ' + esc(datumDe(f.frist)) + '</small></div>';
    });
    html += '</section></div><section class="karte"><div class="karte-kopf"><h2>Datenstand</h2>' +
      '<button data-ziel="stammdaten" class="text-btn">Stammdaten bearbeiten</button></div><div id="healthListe"></div></section>';
  }
  m.innerHTML = html + '</div>';
  if (Store.history().length) {
    var verlauf = document.createElement('button');
    verlauf.className = 'btn no-print';
    verlauf.textContent = 'Buchungsverlauf dieses Mandanten herunterladen (JSON)';
    verlauf.onclick = function () {
      ladeDatei(JSON.stringify(Store.history(), null, 2), 'Buchungsverlauf.json', 'application/json');
    };
    m.appendChild(verlauf);
  }
  var aenderungen = Store.closingHistory();
  if (aenderungen.length) {
    var nachweis = document.createElement('div');
    nachweis.className = 'btn-reihe no-print';
    var wahl = document.createElement('select');
    wahl.setAttribute('aria-label', 'Abschluss für Änderungsnachweis');
    var kennungen = new Set(aenderungen.map(function (x) { return x.closing; }));
    kennungen.forEach(function (id) {
      var eintrag = S.abschluesse.find(function (x) { return x.id === id; });
      var titel = eintrag ? (eintrag.bezeichnung || eintrag.stichtag || 'Abschluss') : 'Entfernter Entwurf';
      wahl.add(new Option(titel + ' · ' + id, id));
    });
    if (aktuell && kennungen.has(aktuell.id)) wahl.value = aktuell.id;
    var abruf = document.createElement('button');
    abruf.id = 'abschlussVerlauf';
    abruf.className = 'btn';
    abruf.textContent = 'Abschlussverlauf herunterladen (JSON)';
    abruf.onclick = function () {
      var zeilen = aenderungen.filter(function (x) { return x.closing === wahl.value; });
      ladeDatei(JSON.stringify(zeilen, null, 2), 'Abschlussverlauf.json', 'application/json');
    };
    nachweis.append(wahl, abruf);
    m.appendChild(nachweis);
  }
  m.querySelector('#weiter').onclick = function () {
    if (neu) setView('stammdaten');
    else if (aktuell) oeffneAbschluss(aktuell.id);
    else dialogNeuerAbschluss('EROEFFNUNGSBILANZ');
  };
  if (neu) {
    m.querySelector('#beispiel').onclick = function () { window.open('?beispiel', '_blank', 'noopener'); };
    m.querySelector('#startTour').onclick = function () { zeigeOnboarding(function () { setView('stammdaten'); }); };

    return;
  }
  if (jahre.length) zeichneVerlauf(m.querySelector('#verlauf'), jahre, aktuell.id);
  function zeigeListe(nurOffen) {
    m.querySelectorAll('.abschluss-row').forEach(function (row) { row.hidden = nurOffen && !Number(row.dataset.offen); });
    m.querySelector('#alle').hidden = !nurOffen;
    var zeit = m.querySelector('.zeitleiste');
    if (zeit) zeit.hidden = nurOffen;
    var leer = m.querySelector('#leer');
    leer.hidden = !!(nurOffen ? offen : liste.length);
    leer.textContent = nurOffen ? 'Keine offenen Buchungen.' : 'Noch kein Abschluss angelegt.';
    m.querySelector('#abschluesse').scrollIntoView({block:'nearest'});
  }
  m.querySelector('#alle').onclick = function () { zeigeListe(false); };
  m.querySelectorAll('[data-ziel]').forEach(function (el) {
    el.onclick = function () {
      var ziel = el.dataset.ziel;
      if (ziel === 'offen' || ziel === 'abschluesse') zeigeListe(ziel === 'offen');
      else setView(ziel);
    };
  });
  m.querySelectorAll('[data-neu]').forEach(function (el) {
    el.onclick = function () { dialogNeuerAbschluss(el.dataset.neu); };
  });
  m.querySelectorAll('[data-oeffne],[data-journal]').forEach(function (el) {
    el.onclick = function () {
      var id = el.dataset.journal;
      if (!id) return oeffneAbschluss(el.dataset.oeffne);
      var nurOffen = !m.querySelector('#alle').hidden;
      oeffneAbschluss(id, 'buchhaltung').then(function (geladen) {
        if (!geladen) return;
        var filter = m.querySelector('#journalStatus');
        if (filter && nurOffen) {
          filter.value = 'offen';
          filter.dispatchEvent(new Event('input'));
        }
        m.querySelector('#journal').scrollIntoView();
      });
    };
  });
  m.querySelectorAll('[data-abdel]').forEach(function (el) {
    el.onclick = async function () {
      if (!confirm('Diesen Abschluss endgültig löschen?')) return;
      var id = el.dataset.abdel;
      try {
        if (!await Store.loescheAbschluss(id)) return fehlerToast('Abschluss konnte nicht gelöscht werden.');
      } catch (e) { return fehlerToast(e); }
      if (S.aktiv && S.aktiv.id === id) S.aktiv = null;
      S.abschluesse = (await Store.ladeState()).abschluesse || [];
      setView('start');
      hinweisToast('Abschluss gelöscht.');
    };
  });
  var box = m.querySelector('#healthListe');
  function datenstand(b) {
    if (!box.isConnected) return;
    var punkte = HealthCheck.pruefe(firma, liste, { modus: Store.beispiel ? 'beispiel' : Store.modus, letzteBuchung: letzte,
      letzteSicherung: b && b.exportiertAm });
    box.innerHTML = punkte.map(function (p) {
      return '<div class="stand ' + p.status + '"><b>' + esc(p.titel) + '</b><p>' + esc(p.detail) + '</p></div>';
    }).join('');
  }
  if (Store.backupStatus) Store.backupStatus().then(datenstand, function () { datenstand(); });
  else datenstand();
}

/* Rechenhilfe ohne Buchungswirkung. Keine automatischen Kursabfragen. */
function renderFx(m) {
  m.innerHTML = '<div class="kopf"><h1>Währungsrechner</h1><p>Vergleiche den Buchwert einer Forderung oder Verbindlichkeit mit ihrem Wert am Stichtag. Die Vorschau verändert keine Buchungen.</p></div>' +
    '<section class="karte"><h2>Stichtagsbewertung</h2><p class="karte-hint">Verwende für alle Eingaben dieselbe Fremdwährung. Gib den Kurs in Euro je Einheit ein.</p>' +
    '<div class="gitter g2">' +
    feldWrap('Posten', '', '<select id="fxArt"><option value="vermoegen">Forderung</option><option value="schulden">Verbindlichkeit</option></select>') +
    feldWrap('Restlaufzeit', '', '<select id="fxLaufzeit"><option value="12">Bis einschließlich ein Jahr</option><option value="13">Über ein Jahr</option></select>') +
    feldWrap('Betrag in Fremdwährung', '', '<input id="fxBetrag" inputmode="decimal" placeholder="1.000,00">') +
    feldWrap('Kurs am Stichtag', '1 Einheit in EUR', '<input id="fxKurs" inputmode="decimal" placeholder="0,9245">') +
    feldWrap('Buchwert in EUR', '', '<input id="fxBuchwert" inputmode="decimal" placeholder="900,00">') +
    '</div></section><section class="karte"><h2>Vorschau</h2><div id="fxErgebnis" role="status"></div></section>' +
    '<p class="karte-hint">Vereinfachte Berechnung nach <a href="https://www.gesetze-im-internet.de/hgb/__256a.html" target="_blank" rel="noopener">§ 256a HGB</a>. Für langfristige Posten wird der ursprüngliche Eurobetrag als Buchwert angenommen. Frühere Wertänderungen und Sonderfälle bitte gesondert prüfen.</p>';
  function aktualisieren() {
    var ausgabe = m.querySelector('#fxErgebnis');
    var daten = Fx.eingabe(m.querySelector('#fxBetrag').value, m.querySelector('#fxKurs').value, m.querySelector('#fxBuchwert').value);
    if (!daten) {
      ausgabe.textContent = 'Gib positive Beträge mit höchstens zwei Nachkommastellen und einen positiven Kurs ein.';
      return;
    }
    daten.art = m.querySelector('#fxArt').value;
    daten.restlaufzeitMonate = Number(m.querySelector('#fxLaufzeit').value);
    var r = Fx.stichtagsbewertung(daten);
    ausgabe.innerHTML = statusZeile('Stichtagswert', geld(r.stichtagswertEur) + ' €') +
      statusZeile('Wertänderung', geld(r.delta) + ' €') +
      statusZeile('GuV-Wirkung', geld(r.guvWirkung) + ' €') +
      '<div class="box box-info">' + esc(r.begruendung) + '</div>';
  }
  m.querySelectorAll('input,select').forEach(function (el) { el.oninput = aktualisieren; });
  aktualisieren();
}
