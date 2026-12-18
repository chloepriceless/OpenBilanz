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

/* AfA-Rechnung je Geschäftsjahr: shared/kontenabschluss.js (testbar). Der
 * Beginnmonat des Geschäftsjahres stammt aus dem jüngsten Jahresabschluss
 * (gjBis); ohne Jahresabschluss gilt das Kalenderjahr. */
function anlagenGj() {
  var jas = (S.abschluesse || []).filter(function (x) { return x.art === 'JAHRESABSCHLUSS' && (x.gjBis || x.stichtag); })
    .sort(function (x, y) { return String(y.gjBis || y.stichtag).localeCompare(String(x.gjBis || x.stichtag)); });
  return { gjBeginnMonat: jas.length ? Abschluss.gjBeginnAusEnde(jas[0].gjBis || jas[0].stichtag) : 1 };
}
function afaPlan(anlage, opt) { return Abschluss.afaPlan(anlage, opt || anlagenGj()); }
function afaImJahr(anlage, jahr, opt) { return Abschluss.afaImJahr(anlage, jahr, opt || anlagenGj()); }
function afaKumuliert(anlage, jahr, opt) { return Abschluss.afaKumuliert(anlage, jahr, opt || anlagenGj()); }
function abgangsJahr(anlage, opt) { return Abschluss.abgangsJahr(anlage, opt || anlagenGj()); }
function restbuchwertAbgang(anlage, opt) { return Abschluss.restbuchwertAbgang(anlage, opt || anlagenGj()); }
/* AfA-Verlauf einer Anlage als Tabelle. */
function afaVerlaufHtml(an) {
  var p = afaPlan(an);
  if (!p.length) return '<div class="karte-hint">Unvollständige Angaben — kein AfA-Plan.</div>';
  var h = '<table class="liste"><thead><tr><th>Geschäftsjahr</th><th>Monate</th>' +
    '<th class="rechts">AfA</th><th class="rechts">Teilwert-AfA</th>' +
    '<th class="rechts">Buchwert GJ-Ende</th></tr></thead><tbody>';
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
  var gj = anlagenGj();
  anlagen.forEach(function (an) {
    var aJahr = Abschluss.anschaffungsJahr(an, gj);   // Geschäftsjahr der Anschaffung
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
    if (ja.status === 'FESTGESTELLT') return fehlerToast('Der Abschluss ist festgestellt und schreibgeschützt.');
    var gjEnde = ja.gjBis || ja.stichtag || '';
    var jahr = parseInt(String(gjEnde).slice(0, 4), 10);
    if (!jahr) { alert('Der Jahresabschluss hat kein Geschäftsjahr.'); return; }
    var anlagen = (S.unternehmen && S.unternehmen.anlagen) || [];
    // AfA je Geschäftsjahr des Abschlusses (abweichendes GJ: z. B. 01.07.-30.06.)
    var gj = { gjBeginnMonat: Abschluss.gjBeginnAusEnde(gjEnde) };
    /* Rumpfgeschäftsjahr nach einer Umstellung (Beginn nach dem regulären
     * GJ-Beginn): Anlagen aus der Zeit davor würden für das volle Jahr
     * abgeschrieben. Nicht still falsch rechnen, sondern sperren. */
    var rumpfAb = ja.gjVon && ja.gjVon > Abschluss.gjStart(jahr, gj) ? ja.gjVon : '';
    var betroffen = rumpfAb ? anlagen.filter(function (an) {
      return String(an.anschaffungsdatum || '') < rumpfAb && afaImJahr(an, jahr, gj).monate > 0;
    }) : [];
    if (betroffen.length) {
      alert('Das Geschäftsjahr dieses Abschlusses beginnt erst am ' + datumDe(rumpfAb) +
        ' (Rumpfgeschäftsjahr). Für ' + betroffen.length + ' Anlagegut(-güter) aus der Zeit davor ' +
        'kann die AfA nicht automatisch zeitanteilig berechnet werden. Bitte diese AfA manuell buchen.');
      return;
    }
    ja.buchungen = ja.buchungen || [];
    ja.protokoll = ja.protokoll || [];
    var managed = Store.managedDepreciation(jaId);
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
      var z = afaImJahr(an, jahr, gj);
      var afaGes = Berechnung.cent(z.afa + (z.teilwert || 0));
      if (afaGes > 0 && !managed.has(String(key))) {
        buchung({ betrag: afaGes, soll: afaKontoZu(an.konto), haben: an.konto,
          text: 'Abschreibung ' + (an.bezeichnung || an.konto || '') + ' ' + jahr +
            (z.teilwert > 0 ? ' (inkl. Teilwertabschreibung)' : ''),
          afaQuelle: key + ':' + jahr });
      }
      // Abgang: Restbuchwert ausbuchen, Erlös vereinnahmen, Ergebnis ausweisen
      if (abgangsJahr(an, gj) === jahr) {
        var R = restbuchwertAbgang(an, gj);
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
        'abzuschreiben/kein Abgang in diesem Jahr oder bereits gebucht bzw. im Journal zur Freigabe vorgemerkt.');
      return;
    }
    ja.protokoll.push({ zeit: new Date().toISOString(),
      text: neu + ' Anlagen-Buchung(en) (AfA/Abgang) aus dem Anlagenverzeichnis übernommen' });
    return Store.speichereAbschluss(ja).then(function (g) {
      if (g && !g.fehler && S.aktiv && S.aktiv.id === ja.id) S.aktiv = g;
      hinweisToast(neu + ' Anlagen-Buchung(en) im Jahresabschluss erzeugt. Dort „Salden ' +
        'übernehmen" überträgt sie in Bilanz und GuV.');
    });
  }).catch(fehlerToast);
}
/* Dialog: Abgang (Verkauf/Verschrottung) und Teilwertabschreibung erfassen. */
function dialogAnlageSonderfall(i) {
  var u = structuredClone(S.unternehmen);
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
    }).catch(fehlerToast);
  };
}
function renderAnlagen(m) {
  if (!S.unternehmen) { setView('stammdaten'); return; }
  var u = S.unternehmen;
  if (!Array.isArray(u.anlagen)) u.anlagen = [];
  var anlagen = u.anlagen;
  // Laufendes Geschäftsjahr (Jahreszahl seines Endes)
  var jahrJetzt = Abschluss.gjJahr(new Date().toISOString().slice(0, 10), anlagenGj());

  var html = '<div class="kopf"><h1>Anlagenverzeichnis &amp; AfA</h1>' +
    '<p>Anlagegüter mit linearer oder degressiver Abschreibung. Aus dem Verzeichnis ' +
    'entstehen Anlagenspiegel und AfA-Buchungen.</p></div>';
  html += '<div class="box box-info"><b>Abschreibung</b>Anlagegüter werden über ihre ' +
    'Nutzungsdauer abgeschrieben (AfA). Die <b>lineare</b> AfA verteilt die Anschaffungs' +
    'kosten gleichmäßig; die <b>degressive</b> AfA (bewegliche Wirtschaftsgüter, ' +
    'Anschaffung 01.07.2025–31.12.2027) schreibt anfangs mehr ab — höchstens das ' +
    'Dreifache der linearen, gedeckelt auf 30 %. Das erste Jahr wird monatsgenau ' +
    'gerechnet (§ 7 EStG).</div>';

  SKR04.setEigene(S.unternehmen?.eigeneKonten, S.unternehmen?.kontenNamen);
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
    (anlagen.length ? ' &middot; Buchwerte zum Ende des Geschäftsjahres ' + jahrJetzt : '') +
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
    feldWrap('Geschäftsjahr', 'Jahreszahl des Geschäftsjahresendes', '<input type="number" id="anSpiegelJahr" value="' +
      jahrJetzt + '">') + '</div><div id="anSpiegel"></div></div>';

  var jas = S.abschluesse.filter(function (x) { return x.art === 'JAHRESABSCHLUSS' && x.status !== 'FESTGESTELLT'; });
  html += '<div class="karte"><h2>AfA-Buchungen übernehmen</h2>' +
    '<div class="karte-hint">Erzeugt für jedes Anlagegut die AfA-Buchung des ' +
    'Geschäftsjahres im Buchungsjournal des gewählten Jahresabschlusses (Soll ' +
    'Abschreibungskonto / Haben Anlagekonto). Anschließend dort „Salden übernehmen".</div>';
  if (!jas.length) {
    html += '<div class="karte-hint">Kein bearbeitbarer Jahresabschluss vorhanden.</div>';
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
    var next = structuredClone(u);
    next.anlagen.push({
      id: 'A-' + Date.now(), bezeichnung: bez,
      konto: document.getElementById('anKonto').value,
      anschaffungsdatum: datum, anschaffungskosten: ak,
      nutzungsdauer: parseInt(document.getElementById('anND').value, 10) || 1,
      methode: document.getElementById('anMethode').value
    });
    Store.speichereUnternehmen(next).then(function (g) {
      if (g && !g.fehler) S.unternehmen = g;
      hinweisToast('Anlagegut hinzugefügt.');
      renderAnlagen(m);
    }).catch(fehlerToast);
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
      var next = structuredClone(u);
      next.anlagen.splice(parseInt(el.dataset.andel, 10), 1);
      Store.speichereUnternehmen(next).then(function (g) {
        if (g && !g.fehler) S.unternehmen = g;
        renderAnlagen(m);
      }).catch(fehlerToast);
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
