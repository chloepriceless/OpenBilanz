/* Flüchtige Übungsfirma. Die Datenquelle hat weder Zugriff auf IndexedDB
 * noch auf die Server-API. Auch Speichern schreibt nur in diese Map. */
function beispielSpeicher() {
  'use strict';
  var jahr = new Date().getFullYear() - 1;
  var firma = {name:'Hafenblick GmbH', rechtsform:'GmbH', ort:'Hamburg', mandantId:'standard',
    stammkapital:25000, gruendungsdatum:jahr + '-01-01'};
  var liste = new Map(), a = neuerAbschluss('JAHRESABSCHLUSS');
  Object.assign(a, {id:'beispiel', mandantId:'standard', bezeichnung:'Jahresabschluss ' + jahr,
    gjVon:jahr + '-01-01', gjBis:jahr + '-12-31', stichtag:jahr + '-12-31'});
  function buche(monat, tag, text, soll, haben, betrag) {
    var datum = jahr + '-' + String(monat).padStart(2,'0') + '-' + String(tag).padStart(2,'0');
    a.buchungen.push({id:'B-' + a.buchungen.length, datum:datum, text:text, soll:soll,
      haben:haben, betrag:betrag, fest:monat < 10, festAm:monat < 10 ? datum + 'T12:00:00Z' : null});
  }
  buche(1,1,'Einzahlung Stammkapital','1800','2900',25000);
  [2,4,3,6,5,8,4,6,9,7,10,5].forEach(function (anzahl, i) {
    buche(i+1,2,'Miete Atelier','6310','1800',840);
    for (var n = 0; n < anzahl; n++) {
      buche(i+1,n+5,'Designauftrag ' + (i+1) + '/' + (n+1),'1800','4000',310 + 85*n);
    }
    buche(i+1,22,'Bürobedarf','6815','1800',43.50 + i);
  });
  Pruefkette.fortschreiben(a.buchungen);
  Buchhaltung.uebernehmeSalden(a);
  liste.set(a.id,a);
  var adapter = StoreAdapter.IdbAdapter({
    listeMandanten: async function () { return [{id:'standard',name:'Beispiel'}]; },
    ladeUnternehmen: async function () { return structuredClone(firma); },
    speichereRechnung: async function(u,a){
      var ab=await this.speichereAbschluss(a);
      firma=structuredClone(u);return {unternehmen:u,abschluss:ab};
    },
    speichereUnternehmen: async function (u) { firma = structuredClone(u); return u; },
    listeAbschluesse: async function () { return Array.from(liste.values()); },
    ladeAbschluss: async function (id) { return structuredClone(liste.get(id)); },
    speichereAbschluss: async function (ab) {
      var kopie = Object.assign({},ab,{mandantId:'standard', geaendertAm:new Date().toISOString()});
      liste.set(ab.id, structuredClone(kopie));
      return kopie;
    },
    loescheAbschluss: async function (id) { return liste.delete(id); },
    leereMandant: async function () { firma = null; liste.clear(); return true; }
  });
  adapter.beispiel = true;
  return adapter;
}
