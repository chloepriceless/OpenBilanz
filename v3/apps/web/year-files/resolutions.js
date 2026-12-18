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
  bsTyp.closest('.karte').addEventListener('input', function () { m.querySelector('#bsDok').replaceChildren(); });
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
      if (S.unternehmen?.rechtsform === 'UG') {
        h += feldWrap('Verlustvortrag aus dem Vorjahr (EUR)', 'Mit P.A.IV abgleichen und als positiven Betrag oder 0 bestätigen',
          '<input class="zahl" type="text" inputmode="decimal" id="bsVerlust">');
        h += '<div class="karte-hint">Die gesamte Einstellung in die gesetzliche Rücklage für dieses Jahr angeben. Bereits eingestellte Beträge einschließen, nicht doppelt buchen. Kapitalerhalt und weitere Ausschüttungssperren prüfen.</div>';
      }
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
  m.querySelector('#bsDok').replaceChildren();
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
    var verlust = wert('#bsVerlust').trim();
    if (typ === 'ergebnis' && [verlust, wert('#bsAussch'), wert('#bsRuecklage')].some(function (v) {
      return v.trim() && !/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:[,.]\d{1,2})?$/.test(v.trim());
    })) return alert('Beträge als nicht negative Eurobeträge mit höchstens zwei Nachkommastellen eingeben.');
    var spez = { verlust: verlust ? Berechnung.num(verlust) : null, aussch: Berechnung.num(wert('#bsAussch')),
                 ruecklage: Berechnung.num(wert('#bsRuecklage')) };
    Store.ladeAbschluss(sel.value).then(function (ab) {
      if (!ab) { alert('Jahresabschluss konnte nicht geladen werden.'); return; }
      if (!Abschluss.werteAbgleich(ab, S.unternehmen?.eigeneKonten).aktuell)
        return alert('Die Abschlusswerte weichen von den Buchungen ab. Bitte zuerst die Salden prüfen und übernehmen.');
      var result = Berechnung.berechne(ab);
      if (!result.bilanz.ausgeglichen) return alert('Bitte die Bilanz vor der Beschlussfassung ausgleichen.');
      if (typ === 'ergebnis') {
        var problem = Steuer.verwendungsFehler(S.unternehmen || {}, ab, result.guv.jahresergebnis, spez, result.bilanz);
        if (problem) return alert(problem);
      }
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
    var alt = Steuer.bilanzvortrag(ab);
    var aussch = Berechnung.cent(s.aussch), ruecklage = Berechnung.cent(s.ruecklage);
    var vortrag = Berechnung.cent(erg + alt - aussch - ruecklage);
    var zeile = function (lbl, betrag) {
      return '<tr><td style="padding:3px 14px 3px 0">' + lbl + '</td>' +
        '<td style="text-align:right;font-variant-numeric:tabular-nums">' +
        geld(betrag) + ' EUR</td></tr>';
    };
    var h = '<h2>Verwendung des Jahresergebnisses</h2>' +
      '<p>Das Geschäftsjahr zum ' + dat(ab.stichtag) + ' schließt mit einem ' +
      (erg < 0 ? 'Jahresfehlbetrag von ' : 'Jahresüberschuss von ') + geld(Math.abs(erg)) + ' EUR. Über die Verwendung wird wie folgt ' +
      'beschlossen:</p><table style="margin:8px 0 4px"><tbody>' +
      (alt ? zeile(alt < 0 ? 'Abzüglich Verlustvortrag aus dem Vorjahr' : 'Zuzüglich Gewinnvortrag aus dem Vorjahr', Math.abs(alt)) : '') +
      zeile('Ausschüttung an die Gesellschafter', aussch) +
      zeile(S.unternehmen?.rechtsform === 'UG' && erg > 0 ? 'Einstellung in die gesetzliche Rücklage (§ 5a GmbHG)' : 'Einstellung in die Gewinnrücklagen', ruecklage) +
      zeile(vortrag < 0 ? 'Verbleibender Verlustvortrag' : 'Vortrag auf neue Rechnung (Gewinnvortrag)', vortrag) +
      '</tbody></table>';
    if (aussch > 0) {
      h += '<p>Die Ausschüttung wird im Verhältnis der Geschäftsanteile ausgezahlt.</p>';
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
