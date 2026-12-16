/* Gemeinsame Seitenliste für Navigation, Suche und Seitenwechsel. */
var Navigation = (function () {
  'use strict';
  function seiten() {
    return [
      ['start', 'Startseite', renderStart],
      ['fristen', 'Fristen & Pflichten', renderFristen],
      ['editor', 'Bilanz & GuV', BilanzEditor.render, 'Abschluss', 'abschluss'],
      ['buchhaltung', 'Buchhaltung', Buchhaltung.render, 'Jahr', 'journal'],
      ['rechnungen', 'Ausgangsrechnungen', Faktura.rechnungen, 'Jahr', 'rechnung'],
      ['bwa', 'BWA', renderBwa, 'Jahr', 'diagramm'],
      ['steuer', 'Steuern', renderSteuer, 'Jahr', 'prozent', 'KSt, Soli, GewSt'],
      ['ustva', 'Umsatzsteuer', renderUstva, 'Jahr', 'fristen', 'UStVA'],
      ['kapst', 'Kapitalertragsteuer', renderKapst, 'Jahr', 'prozent'],
      ['ebilanz', 'E-Bilanz', Ausgabe.ebilanz, 'Abschluss', 'export'],
      ['offenlegung', 'Offenlegung', Ausgabe.offenlegung, 'Jahr', 'beschluesse'],
      ['druck', 'Druckansicht', Ausgabe.druck, 'Abschluss', 'druck'],
      ['stammdaten', 'Unternehmensdaten', renderStammdaten, 'Stammdaten'],
      ['kunden', 'Kunden', Faktura.kunden, 'Stammdaten'],
      ['anlagen', 'Anlagenverzeichnis', renderAnlagen, 'Stammdaten', 'anlagen', 'AfA'],
      ['verfahrensdoku', 'Verfahrensdokumentation', renderVerfahrensdoku, 'Stammdaten', 'verfahrensdoku', 'GoBD'],
      ['hilfe', 'Buchungshilfe', renderHilfe, 'Werkzeuge', 'hilfe', 'SKR04-Beispiele'],
      ['glossar', 'Glossar', renderGlossar, 'Werkzeuge'],
      ['beschluesse', 'Gesellschafterbeschlüsse', renderBeschluesse, 'Werkzeuge'],
      ['fx', 'Währungsrechner', renderFx, 'Werkzeuge']
    ].map(function (x) {
      return {id:x[0], titel:x[1], render:x[2], gruppe:x[3] || '', icon:x[4] || x[0], suche:x[5],
        abschluss:x[3] === 'Jahr' || x[3] === 'Abschluss', nurJahr:x[3] === 'Jahr'};
    });
  }
  function aktuell() {
    return S.aktiv || S.abschluesse.find(a=>a.id===Store.connected) || S.abschluesse.slice().sort(function (a,b) {
      return String(b.geaendertAm || b.stichtag).localeCompare(String(a.geaendertAm || a.stichtag));
    })[0];
  }
  function verfuegbar(a) {
    return seiten().filter(function (s) {
      return !s.abschluss || (a && (!s.nurJahr || a.art === 'JAHRESABSCHLUSS'));
    });
  }
  function titel(s, a) {
    return s.id === 'editor' && a.art === 'EROEFFNUNGSBILANZ' ? 'Bilanz' : s.titel;
  }
  function oeffnen(s, a) {
    if (s.abschluss && (!S.aktiv || S.aktiv.id !== a.id)) return oeffneAbschluss(a.id, s.id);
    setView(s.id);
  }
  function eintraege(add) {
    var a = aktuell();
    verfuegbar(a).forEach(function (s) {
      add(titel(s,a) + (s.suche ? ' (' + s.suche + ')' : ''),
        s.abschluss ? a.bezeichnung || a.stichtag : s.gruppe || 'Übersicht',
        function () { oeffnen(s,a); }, s.abschluss ? 'Abschluss' : 'Reiter');
    });
  }
  function auswahl(id, name, liste, aktiv, plus) {
    return '<div class="nav-grp">' + name + '</div><div class="nav-wahl"><select id="' + id +
      '" aria-label="' + name + '">' + liste.map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (aktiv === x.id ? ' selected' : '') + '>' +
          esc(x.name || x.bezeichnung || x.stichtag || x.id) + '</option>';
      }).join('') + '</select>' + plus + '</div>';
  }
  function menueleiste() {
    document.getElementById('firmaName').textContent = (S.unternehmen && S.unternehmen.name) || 'Keine Firma';
    var nav = document.getElementById('nav'), scroll = nav.scrollTop, a = aktuell(), liste = verfuegbar(a);
    function gruppe(name) {
      return liste.filter(function (s) {
        return s.abschluss ? name === 'Abschluss' : s.gruppe === name;
      }).map(function (s) {
        return '<button class="nav-item' + (S.view === s.id ? ' aktiv" aria-current="page"' : '"') +
          (s.abschluss ? ' data-sub="' : ' data-view="') + s.id + '">' + symbol(s.icon) +
          '<span>' + esc(titel(s,a)) + '</span></button>';
      }).join('');
    }
    var neu = '<button class="btn" data-akt="neu" title="Neuer Abschluss" aria-label="Neuer Abschluss">';
    nav.innerHTML = auswahl('mandantWahl', 'Mandant', S.mandanten.length ? S.mandanten :
      [{id:'standard', name:'Standard'}], S.aktiverMandant, '<button class="btn" id="mandantNeu" ' +
      'title="Neuen Mandanten anlegen" aria-label="Neuen Mandanten anlegen">' + symbol('neu') + '</button>') +
      gruppe('') + (a ? auswahl('abschlussWahl', 'Abschluss', S.abschluesse, a.id, neu + symbol('neu') + '</button>') :
        neu + symbol('neu') + 'Neuer Abschluss</button>') + gruppe('Abschluss') +
      '<div class="nav-grp">Stammdaten</div>' + gruppe('Stammdaten') +
      '<div class="nav-grp">Werkzeuge</div>' + gruppe('Werkzeuge');
    nav.scrollTop = scroll;
    nav.querySelector('#mandantNeu').hidden = !!Store.beispiel;
    nav.querySelector('#mandantWahl').onchange = function () { mandantWechseln(this.value); };
    nav.querySelector('#mandantNeu').onclick = function () { menue(false); mitSpeichern(dialogNeuerMandant); };
    nav.querySelector('[data-akt]').onclick = function () {
      menue(false);
      mitSpeichern(function () { dialogNeuerAbschluss(); });
    };
    if (a) nav.querySelector('#abschlussWahl').onchange = function () {
      var id = this.value, ziel = S.abschluesse.find(function (x) { return x.id === id; });
      var seite = verfuegbar(ziel).find(function (s) { return s.abschluss && s.id === S.view; });
      this.value = a.id;
      menue(false);
      mitSpeichern(function () { oeffneAbschluss(id, seite ? seite.id : 'editor'); });
    };
    nav.querySelectorAll('.nav-item').forEach(function (el) {
      var seite = liste.find(function (s) { return s.id === (el.dataset.view || el.dataset.sub); });
      el.onclick = function () { menue(false); mitSpeichern(function () { oeffnen(seite,a); }); };
    });
  }
  function render(view, m) {
    if (view === 'assistent') return renderAssistent(m);
    var seite = verfuegbar(S.aktiv).find(function (s) { return s.id === view; });
    if (seite) seite.render(m);
    else setView('start');
  }
  return { aktuell, verfuegbar, oeffnen, menueleiste:menueleiste, eintraege:eintraege, render:render };
})();
var renderNav = Navigation.menueleiste;

/* Beim Wechsel nur ausblenden. So bleiben Eingaben und Ereignisse erhalten. */
var Bereiche = {
  leiste: function (tabs) {
    return '<div class="bereiche" role="group" aria-label="Bereiche">' + Object.keys(tabs).map(function (id) {
      return '<button data-bereich="' + id + '">' + esc(tabs[id]) + '</button>';
    }).join('') + '</div>';
  },
  binden: function (m, start, wechsel) {
    var knoepfe = m.querySelectorAll('[data-bereich]'), inhalte = m.querySelectorAll('[data-panel]');
    function zeige(id) {
      inhalte.forEach(function (panel) { panel.hidden = panel.dataset.panel !== id; });
      knoepfe.forEach(function (el) { el.setAttribute('aria-pressed', String(el.dataset.bereich === id)); });
      wechsel(id);
    }
    knoepfe.forEach(function (el) { el.onclick = function () { zeige(el.dataset.bereich); }; });
    zeige(start);
  }
};
