'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const Config=require('../lib/config'),P=require('../public/shared/booking-utils'),SKR04=require('../public/shared/skr04'),Datev=require('../public/shared/datev'),J=require('../public/shared/journalexport'),G=require('../public/shared/gdpdu'),K=require('../public/shared/pruefkette'),R=require('../public/shared/booking-reports'),S=require('../lib/store'),API=require('../lib/booking-api');
const book=(extra={})=>({id:'B1',datum:'2025-11-30',soll:'6855',haben:'1830',text:'Gebühr €',betrag:12.34,...extra});
function temp(){return fs.mkdtempSync(path.join(os.tmpdir(),'ob-bookkeeping-'));}
function withStore(fn){const dir=temp(),old=S.getDataDir();try{S.setDataDir(dir);S.init();S.speichereUnternehmen({name:'Test',eigeneKonten:[{nr:'99999',name:'Broker',vorlage:'1830',seite:'AKTIV',pos:'B.IV'}]},'standard');S.speichereAbschluss({id:'2025',art:'JAHRESABSCHLUSS',stichtag:'2025-12-31',gjVon:'2025-01-01',gjBis:'2025-12-31',status:'ENTWURF',buchungen:[]},'standard');return fn();}finally{S.setDataDir(old);fs.rmSync(dir,{recursive:true,force:true});SKR04.setEigene([]);}}
test('HOCON: verschachtelte und Punktpfade, Kommentare, lokale Datei, Env und CLI',()=>{const d=temp(),f=path.join(d,'local.conf');try{fs.writeFileSync(f,'server { port = 3999 }\n# Kommentar\nfeatures.booking-search = false\npython.executable = "D:/Python/python.exe"\n');const c=Config.load(['--config',f,'--set','server.port=4001'],{PORT:'4000'});assert.equal(c['server.port'],4001);assert.equal(c['python.executable'],'D:/Python/python.exe');assert.equal(Config.frontend(c).features['booking-search'],false);assert.equal(Config.frontend(c).maxResults,10);assert.ok(!('token' in Config.frontend(c)));assert.ok(Object.isFrozen(c));}finally{fs.rmSync(d,{recursive:true,force:true});}});
test('HOCON: ungültige Werte, unbekannte Schlüssel und fehlendes API-Geheimnis',()=>{assert.throws(()=>Config.load(['--set','booking-search.max-results=0'],{}));assert.throws(()=>Config.load(['--set','foo.bar=true'],{}));assert.throws(()=>Config.load(['--set','api.enabled=true'],{}));assert.throws(()=>Config.parse('server { port=3000'));});
test('Kontenrahmen-Update: eigene Nummer kollidiert, Zuordnung und Name bleiben erhalten',()=>{try{const base=SKR04.standardKonto('1830'),own={nr:'1830',name:'Eigenes Brokerkonto',seite:'AKTIV',pos:'B.II',vorlage:'1500'};SKR04.setEigene([own],{'1800':'Hausbank EUR','99998':'Entferntes Standardkonto'});assert.equal(SKR04.kontoFinden('1830').name,own.name);assert.equal(SKR04.kontoFinden('1830').pos,'B.II');assert.equal(SKR04.kontoFinden('1830').rahmenKonflikt,true);assert.equal(SKR04.alleKonten().filter(k=>k.nr==='1830').length,1);assert.equal(SKR04.kontoFinden('1800').name,'Hausbank EUR');assert.notEqual(SKR04.standardKonto('1800').name,'Hausbank EUR');assert.deepEqual(SKR04.standardKonto('1830'),base);assert.equal(own.name,'Eigenes Brokerkonto');}finally{SKR04.setEigene([]);}});
test('Individuelle Konten und Namen werden unverändert in Mandantendaten gespeichert',()=>withStore(()=>{let u=S.ladeUnternehmen('standard');u.kontenNamen={'1800':'Hausbank','99998':'Nicht mehr vorhanden'};S.speichereUnternehmen(u,'standard');let fresh=S.ladeUnternehmen('standard');assert.deepEqual(fresh.kontenNamen,u.kontenNamen);assert.deepEqual(fresh.eigeneKonten,u.eigeneKonten);assert.equal(S.ladeUnternehmen('other'),null);}));
test('Schnellsuche: beliebige Fragmente, mehrere Suchwörter, Umlaut, Limit und Sortierung',()=>{let b=Array.from({length:15},(_,i)=>book({datum:'2025-01-'+String(i+1).padStart(2,'0'),text:'Kontoführungsgebühr BANK'}));let hits=P.search(b.reverse(),'FUHRUNG gebuhr bank',10);assert.equal(hits.length,10);assert.equal(hits[0].datum,'2025-01-06');assert.equal(hits[9].datum,'2025-01-15');assert.equal(P.search(b,'',10).length,0);});
test('Buchungssuche UI: optional in Buchung-erfassen-Karte integriert und optisch getrennt',()=>{const src=fs.readFileSync(path.join(__dirname,'..','public','app.js'),'utf8');const form=src.indexOf('<div class=\"karte\"><h2>Buchung erfassen</h2>');const search=src.indexOf("if (appFeatureEnabled('booking-search')) html += '<hr class=\"account-section-divider\"><h2>Buchung suchen und kopieren</h2>",form);const close=src.indexOf("html += '</div>';",search);assert.ok(form>=0);assert.ok(search>form);assert.ok(close>search);assert.equal(src.includes('<div class=\"karte\"><h2>Buchung suchen und kopieren</h2>'),false);});
test('Kopierdatum: Januar, zuletzt erfasst, Altdaten ohne Metadatum, kurzer Monat',()=>{const a={stichtag:'2026-12-31',gjVon:'2026-01-01',buchungen:[]};assert.equal(P.copyDate(a,book()),'2026-01-30');a.letztesErfassungsdatum='2026-02-01';assert.equal(P.copyDate(a,book()),'2026-02-28');delete a.letztesErfassungsdatum;a.buchungen=[book({datum:'2026-07-01'})];assert.equal(P.copyDate(a,book()),'2026-07-30');assert.throws(()=>P.copyDate({...a,gjVon:'2026-10-01'},book()));});
test('Belegfelder: Ziffernfolgen einschließlich führender Nullen und 0',()=>{assert.equal(P.digits('00012'),'00012');assert.equal(P.digits(0),'0');assert.equal(P.digits(null),'');for(const v of ['12a','-1','1.2',' 1','12e3',false])assert.throws(()=>P.digits(v));});
test('DATEV: ANSI, UTF-8 und Auto-Erkennung ohne Zeichenverlust',()=>{const buf=Uint8Array.from([71,101,98,252,104,114,32,128]);assert.equal(P.decode(buf,'windows-1252').text,'Gebühr €');assert.equal(P.decode(buf,'auto').encoding,'windows-1252');assert.equal(P.decode(new TextEncoder().encode('Gebühr €'),'auto').text,'Gebühr €');assert.throws(()=>P.decode(buf,'utf-8'));});
test('DATEV: Rundlauf Belegfeld 1, Positionspräfix, Text und Datum',()=>{const a={gjVon:'2025-01-01',stichtag:'2025-12-31',buchungen:[book({belegnummer:'0017',belegposition:'12',text:'ABC'})]};const csv=Datev.erzeuge(a,{});assert.match(csv,/"0017"/);assert.match(csv,/"12\. ABC"/);const b=Datev.parse(csv).buchungen[0];assert.equal(b.belegnummer,'0017');assert.equal(b.belegposition,'12');assert.equal(b.text,'ABC');assert.equal(b.datum,'2025-11-30');assert.equal(Datev.parse(csv,{receiptPosition:false}).buchungen[0].text,'12. ABC');assert.throws(()=>Datev.erzeuge({...a,buchungen:[book({text:'x'.repeat(61)})]},{}));});
test('DATEV: Wirtschaftsjahresbeginn bestimmt Datum bei abweichendem Geschäftsjahr',()=>{const a={gjVon:'2025-07-01',gjBis:'2026-06-30',buchungen:[book({datum:'2026-02-03'})]};assert.equal(Datev.parse(Datev.erzeuge(a,{})).buchungen[0].datum,'2026-02-03');});
test('Journal CSV, JSON, GDPdU: eigene Belegnummer und Position werden ausgegeben',()=>{const a={buchungen:[book({belegnummer:'0017',belegposition:'12'})]};assert.match(J.csv(a),/;0017;12/);assert.equal(JSON.parse(J.json(a)).buchungen[0].belegnummer,'0017');assert.match(G.csv(a),/;0017;12/);assert.match(G.indexXml(a,{},'journal.csv'),/<Name>Belegposition<\/Name>/);});
test('Prüfkette: Alt-Hash bleibt gültig, Manipulation der neuen Felder erkennbar',()=>{const b=book({fest:true});K.fortschreiben([b]);const hash=b.hash;b.belegnummer='';b.belegposition='';assert.equal(K.pruefe([b]).ok,true);assert.equal(b.hash,hash);const n=book({id:'B2',fest:true,belegnummer:'001',belegposition:'2'});K.fortschreiben([b,n]);assert.equal(K.pruefe([b,n]).ok,true);n.belegposition='3';assert.equal(K.pruefe([b,n]).ok,false);});
test('API: Insert, Update, eigener Kontenrahmen, keine Festschreibung, Protokoll und exakte Schlüssel',()=>withStore(()=>{let input=book({soll:'99999',belegnummer:'0017'});const r=API.upsert('standard',2025,input);assert.equal(r.aktion,'inserted');assert.equal(r.buchung.fest,undefined);const r2=API.upsert('standard',2025,{...input,betrag:20});assert.equal(r2.aktion,'updated');assert.equal(r2.buchung.id,r.buchung.id);assert.equal(S.ladeAbschluss('2025').buchungen.length,1);assert.equal(S.ladeAbschluss('2025').protokoll.length,2);assert.equal(S.ladeAbschluss('2025').buchungen[0].belegnummer,'0017');}));
test('API: Festschreibung, Mehrdeutigkeit, unzulässige Eingaben und Mandantengrenze',()=>withStore(()=>{const a=S.ladeAbschluss('2025');a.buchungen=[book({fest:true})];S.speichereAbschluss(a);assert.throws(()=>API.upsert('standard',2025,book()),{code:409});a.buchungen=[book(),book({id:'B2'})];S.speichereAbschluss(a);assert.throws(()=>API.upsert('standard',2025,book()),{code:409});assert.throws(()=>API.upsert('standard',2025,book({datum:'2025-02-30'})),{code:400});assert.throws(()=>API.upsert('standard',2025,book({belegnummer:'xyz'})),{code:400});assert.throws(()=>API.select('other',2025),{code:404});assert.throws(()=>API.select('standard',2024),{code:404});}));
test('PDF: Perioden- und Statusfilter, Sachkontenbereich, Anfangssaldo, PDF-Bytes und Seiten',()=>{const a={buchungen:[book({datum:'2025-01-01',betrag:10,fest:true}),book({datum:'2025-02-01',betrag:20,fest:true}),book({datum:'2025-02-02',betrag:30})]};const o={kind:'accounts',from:'2025-02-01',to:'2025-02-28',scope:'journal',accountFrom:'1830',accountTo:'1830',orientation:'landscape'};const groups=R.groups(a,o,()=> 'Bank');assert.equal(groups.length,1);assert.equal(groups[0].opening,-1000);assert.equal(groups[0].rows.length,1);assert.equal(groups[0].rows[0].h,2000);const pdf=Buffer.from(R.generate(a,{name:'Muster UG'},o));assert.match(pdf.toString('ascii'),/^%PDF-1\.4/);assert.match(pdf.toString('ascii'),/\/Count 1/);assert.match(pdf.toString('ascii'),/%%EOF/);const many={buchungen:Array.from({length:100},()=>book({datum:'2025-02-01'}))};const jp=Buffer.from(R.generate(many,{name:'Muster UG'},{...o,kind:'journal',scope:'all'})).toString('ascii');assert.ok(Number(jp.match(/\/Count (\d+)/)[1])>1);});

test('Datum: deutsches Anzeigeformat, ISO-Rundlauf, leere Werte und echte Kalendertage',()=>{
 const D=require('../public/shared/date-ui');
 assert.equal(D.format('2026-12-31'),'31.12.2026');
 assert.equal(D.parse('31.12.2026'),'2026-12-31');
 assert.equal(D.parse('1.2.2026'),'2026-02-01');
 assert.equal(D.parse('29.02.2024'),'2024-02-29');
 assert.equal(D.parse('29.02.2000'),'2000-02-29');
 for(const invalid of ['29.02.2026','29.02.1900','31.04.2026','12/31/2026','2026-12-31','31.13.2026','0.1.2026','01.01.0000','31.12.26'])assert.equal(D.parse(invalid),null);
 assert.equal(D.parse(''),'');assert.equal(D.format(''),'');
});
test('PDF: deutsche Datumswerte und Sachkontoüberschrift ohne erfundene Bezeichnung',()=>{
 const a={buchungen:[book({datum:'2026-12-31'})]};
 const o={kind:'accounts',from:'2026-01-01',to:'2026-12-31',scope:'all',orientation:'landscape',accountFrom:'1830',accountTo:'1830'};
 const u={name:'Muster UG',strasse:'Musterstraße 7',plz:'40699',ort:'Erkrath'};
 const g=R.groups(a,o,()=> '');
 assert.equal(g[0].title,'Sachkonto 1830');assert.equal(g[0].rows[0].cells[0],'31.12.2026');
 assert.equal(R.groups(a,{...o,kind:'journal'})[0].rows[0].cells[0],'31.12.2026');
 const decoded=Buffer.from(R.generate(a,u,o)).toString('ascii').replace(/\\([0-7]{3})/g,(_,n)=>String.fromCharCode(parseInt(n,8)));
 assert.ok(decoded.includes('Muster UG, Musterstraße 7, 40699 Erkrath'));
 assert.ok(decoded.includes('01.01.2026'));assert.ok(decoded.includes('31.12.2026'));
 assert.ok(decoded.includes('(Sachkonto 1830)'));assert.ok(!decoded.includes('Konto 1830)'));
 assert.equal(a.buchungen[0].datum,'2026-12-31');
 assert.ok(J.csv(a).includes('2026-12-31'));
});

test('Konfigurierbares Datumsformat: HOCON, Frontend, Rundlauf und PDF; Datenformate bleiben ISO',()=>{
 const D=require('../public/shared/date-ui');
 const examples={'dd.MM.yyyy':'31.12.2026','yyyy-MM-dd':'2026-12-31','dd/MM/yyyy':'31/12/2026','MM/dd/yyyy':'12/31/2026','dd-MM-yyyy':'31-12-2026'};
 const a={buchungen:[book({datum:'2026-12-31'})]};
 const o={kind:'journal',from:'2026-01-01',to:'2026-12-31',scope:'all',orientation:'landscape'};
 try {
  for(const [pattern,shown] of Object.entries(examples)){
   const c=Config.load(['--set','display.date-format="'+pattern+'"'],{});
   assert.equal(Config.frontend(c).dateFormat,pattern); D.configure(pattern);
   assert.equal(D.format('2026-12-31'),shown);assert.equal(D.parse(shown),'2026-12-31');
   assert.equal(D.parse(D.format('2024-02-29')),'2024-02-29');assert.equal(D.parse(D.format('2026-02-29')),null);
   assert.equal(R.groups(a,o)[0].rows[0].cells[0],shown);
   const decoded=Buffer.from(R.generate(a,{name:'Muster UG'},o)).toString('ascii').replace(/\\([0-7]{3})/g,(_,n)=>String.fromCharCode(parseInt(n,8)));
   assert.ok(decoded.includes(shown));assert.equal(a.buchungen[0].datum,'2026-12-31');assert.ok(J.csv(a).includes('2026-12-31'));
  }
  assert.throws(()=>D.configure('dd.MM.yy'));assert.throws(()=>Config.load(['--set','display.date-format="dd.MM.yy"'],{}));
 } finally {D.configure('dd.MM.yyyy');}
});

 test('Sachkonten-PDF: effektive Bezeichnung aus Standard, Alias und eigenem Konto',()=>{
 const o={kind:'accounts',from:'2026-01-01',to:'2026-12-31',scope:'all',orientation:'landscape'};
 const a={buchungen:[book({datum:'2026-12-31',soll:'99999',haben:'1830'}),book({datum:'2026-12-31',soll:'6855',haben:'1830'})]};
 const resolve=nr=>SKR04.kontoFinden(nr)?.name||'';
 try {
  SKR04.setEigene([{nr:'99999',name:'Broker USD',seite:'AKTIV',pos:'B.IV',vorlage:'1830'}],{'1830':'Hausbank EUR'});
  const titles=R.groups(a,o,resolve).map(g=>g.title);
  assert.deepEqual(titles,['Sachkonto 1830 – Hausbank EUR','Sachkonto 6855 – '+SKR04.standardKonto('6855').name,'Sachkonto 99999 – Broker USD']);
  const decoded=Buffer.from(R.generate(a,{name:'Muster UG'},o,resolve)).toString('ascii').replace(/\\([0-7]{3})/g,(_,n)=>String.fromCharCode(parseInt(n,8)));
  assert.ok(decoded.includes('Sachkonto 1830 '+String.fromCharCode(150)+' Hausbank EUR'));
  assert.ok(decoded.includes('Sachkonto 99999 '+String.fromCharCode(150)+' Broker USD'));
  assert.ok(decoded.includes(SKR04.standardKonto('6855').name));
 } finally {SKR04.setEigene([]);}
});


test('UTF-8 remains the storage format for DATEV imports from different code pages',()=>withStore(()=>{
 const utf=new TextEncoder().encode('Gebühr €'),ansi=Uint8Array.from([71,101,98,252,104,114,32,128]);
 for(const [bytes,enc] of [[utf,'utf-8'],[ansi,'windows-1252']]){
  const a=S.ladeAbschluss('2025','standard');a.buchungen.push(book({id:enc,text:P.decode(bytes,enc).text}));S.speichereAbschluss(a,'standard');
 }
 const file=path.join(S.getDataDir(),'mandanten','standard','abschluesse','2025.json');
 const data=new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(file));
 assert.deepEqual(JSON.parse(data).buchungen.map(b=>b.text),['Gebühr €','Gebühr €']);
 const original=Buffer.from(data);fs.writeFileSync(file,Buffer.from([0x7b,0xff,0x7d]));
 assert.throws(()=>S.ladeAbschluss('2025','standard'),/UTF-8\/JSON erwartet/);
 assert.throws(()=>S.speichereAbschluss({id:'2025'},'standard'),/UTF-8\/JSON erwartet/);
 assert.deepEqual(fs.readFileSync(file),Buffer.from([0x7b,0xff,0x7d]));
 fs.writeFileSync(file,original);assert.equal(S.ladeAbschluss('2025','standard').buchungen.length,2);
}));
test('Default DATEV encoding, optional button color and date format remain configurable',()=>{
 const d=temp(),f=path.join(d,'empty.conf');try{fs.writeFileSync(f,'');
 let c=Config.load(['--config',f],{});assert.equal(c['datev.import.encoding'],'utf-8');assert.equal(Config.frontend(c).features['light-blue-buttons'],false);
 c=Config.load(['--config',f,'--set','datev.import.encoding="windows-1252"','--set','features.light-blue-buttons=true','--set','display.date-format="MM/dd/yyyy"'],{});
 assert.equal(Config.frontend(c).datevEncoding,'windows-1252');assert.equal(Config.frontend(c).features['light-blue-buttons'],true);assert.equal(Config.frontend(c).dateFormat,'MM/dd/yyyy');
 }finally{fs.rmSync(d,{recursive:true,force:true});}
});
test('Copy creates only a form draft without modifying source, current journal or receipt metadata',()=>{
 const source=book({datum:'2024-01-31',belegnummer:'17',belegposition:'12',fest:true,beleg:{sha256:'old'}});
 const a={stichtag:'2025-12-31',gjVon:'2025-01-01',gjBis:'2025-12-31',letztesErfassungsdatum:'2025-02-01',buchungen:[]};
 const old=JSON.stringify(a), oldSource=JSON.stringify(source); const draft=P.copyDraft(a,source);
 assert.deepEqual(draft,{datum:'2025-02-28',soll:'6855',haben:'1830',text:'Gebühr €',betrag:12.34,belegnummer:'',belegposition:''});
 assert.equal(JSON.stringify(a),old);assert.equal(JSON.stringify(source),oldSource);assert.ok(!('id' in draft));assert.ok(!('fest' in draft));
});

// Both raw configuration flags are tested, including the dependent invalid combination.
const RF=require('../public/shared/receipt-fields');
const receiptMatrix=[[false,false],[false,true],[true,false],[true,true]];
const receiptOptions=(n,p)=>({receiptNumber:n,receiptPosition:p});
const receiptBooking=()=>book({belegnummer:'0017001',belegposition:'7654321',text:'ABC'});
test('Beleg-Features: HOCON and effective frontend dependency in all four combinations',()=>{
 for(const [n,p] of receiptMatrix){
  const c=Config.load(['--set','features.receipt-number='+n,'--set','features.receipt-position='+p],{});
  assert.equal(c['features.receipt-number'],n);assert.equal(c['features.receipt-position'],n&&p);
  const f=Config.frontend(c).features;assert.equal(f['receipt-number'],n);assert.equal(f['receipt-position'],n&&p);
  assert.deepEqual(RF.fromFeatures(f),receiptOptions(n,n&&p));
  assert.equal(RF.label(receiptOptions(n,p)),n?(p?'Belegnr. / Pos.':'Belegnr.'):'');
 }
});
test('Beleg-Features: CSV/JSON and GDPdU schema omit disabled fields, original journal remains intact',()=>{
 const a={buchungen:[receiptBooking()]};const original=JSON.stringify(a);
 for(const [n,p] of receiptMatrix){const o=receiptOptions(n,p),num=n,pos=n&&p;
  const fields=['Datum','Soll','Haben','Betrag','Text','Festgeschrieben',...(num?['Belegnummer']:[]),...(pos?['Belegposition']:[])];
  const rows=J.csv(a,o).trim().split(/\r?\n/);assert.deepEqual(rows[0].replace(/^\uFEFF/,'').split(';'),fields);
  assert.equal(rows[1].split(';').length,fields.length);assert.equal(rows[1].includes('0017001'),num);assert.equal(rows[1].includes('7654321'),pos);
  const b=JSON.parse(J.json(a,o)).buchungen[0];assert.equal(Object.hasOwn(b,'belegnummer'),num);assert.equal(Object.hasOwn(b,'belegposition'),pos);
  if(num)assert.equal(b.belegnummer,'0017001');if(pos)assert.equal(b.belegposition,'7654321');
  const g=G.erzeuge(a,{},o);assert.equal(g.csv.trim().split(';').length,fields.length);
  assert.equal(g.indexXml.includes('<Name>Belegnummer</Name>'),num);assert.equal(g.indexXml.includes('<Name>Belegposition</Name>'),pos);
  assert.equal(g.csv.includes('0017001'),num);assert.equal(g.csv.includes('7654321'),pos);
 }
 assert.equal(JSON.stringify(a),original);
});
test('Beleg-Features: DATEV fixed layout, suppressed metadata, and untouched text when prefix parsing disabled',()=>{
 const a={gjVon:'2025-01-01',stichtag:'2025-12-31',buchungen:[receiptBooking()]};const full=Datev.erzeuge(a,{});
 for(const [n,p] of receiptMatrix){const o=receiptOptions(n,p),pos=n&&p;
  const csv=Datev.erzeuge(a,{},o),lines=csv.trim().split(/\r?\n/);
  assert.equal(Datev.splitCsv(lines[1]).length,Datev.splitCsv(lines[2]).length);
  const row=Datev.splitCsv(lines[2]);assert.equal(row[10],n?'0017001':'');assert.equal(row[13],pos?'7654321. ABC':'ABC');
  const b=Datev.parse(full,o).buchungen[0];assert.equal(Object.hasOwn(b,'belegnummer'),n);assert.equal(Object.hasOwn(b,'belegposition'),pos);assert.equal(b.text,pos?'ABC':'7654321. ABC');
  if(n)assert.equal(b.belegnummer,'0017001');if(pos)assert.equal(b.belegposition,'7654321');
  assert.equal(!!Datev.parse(full.replace('"0017001"','"foreign-ref"'),o).fehler,n);
 }
});
test('Beleg-Features: journal/account PDF data, headings, totals and multiple pages in all modes',()=>{
 const a={buchungen:Array.from({length:80},()=>receiptBooking())};const original=JSON.stringify(a);
 for(const [n,p] of receiptMatrix)for(const kind of ['journal','accounts'])for(const orientation of ['portrait','landscape']){
  const o={kind,orientation,from:'2025-01-01',to:'2025-12-31',scope:'all',accountFrom:'1830',accountTo:'1830',...receiptOptions(n,p)};
  const g=R.groups(a,o)[0];assert.equal(g.rows[0].cells.length,(kind==='journal'?12:6)+(n?1:0));
  assert.equal(g.rows[0].cells.includes(n&&p?'0017001 / 7654321':'0017001'),n);
  const pdf=Buffer.from(R.generate(a,{name:'Muster UG'},o)).toString('ascii').replace(/\\([0-7]{3})/g,(_,v)=>String.fromCharCode(parseInt(v,8)));
  assert.ok(Number(pdf.match(/\/Count (\d+)/)[1])>1);assert.equal(pdf.includes('0017001'),n);assert.equal(pdf.includes('7654321'),n&&p);
  assert.equal(pdf.includes('Beleg / Pos.'),n&&p);assert.ok(pdf.includes('Gesamtsumme'));assert.ok(pdf.includes('987,20'));assert.ok(!pdf.includes('undefined'));assert.ok(!pdf.includes('NaN'));
 }
 assert.equal(JSON.stringify(a),original);
});
test('Beleg-Features: external API omits disabled properties, rejects disabled nonempty input and preserves history',()=>withStore(()=>{
 const a=S.ladeAbschluss('2025');a.buchungen=[receiptBooking()];S.speichereAbschluss(a);
 for(const [n,p] of receiptMatrix){const o=receiptOptions(n,p);const c={'api.enabled':true,'api.token':'test-token','features.receipt-number':n,'features.receipt-position':p};
  const request=(method,path,body)=>{let response;API.handle({method,headers:{authorization:'Bearer test-token'}},{},path,{mandant:'standard',jahr:'2025'},c,(_,status,data)=>{response={status,data};},(_,cb)=>cb(null,body));return response;};
  const get=request('GET','/api/buchungen');assert.equal(get.status,200);assert.equal(Object.hasOwn(get.data.buchungen[0],'belegnummer'),n);assert.equal(Object.hasOwn(get.data.buchungen[0],'belegposition'),n&&p);
  const update=request('POST','/api/buchungen/upsert',{...book({text:'ABC'}),...(n?{}:{belegnummer:''}),...(n&&p?{}:{belegposition:''})});assert.equal(update.status,200);assert.equal(Object.hasOwn(update.data.buchung,'belegnummer'),n);assert.equal(Object.hasOwn(update.data.buchung,'belegposition'),n&&p);
  if(!n)assert.equal(request('POST','/api/buchungen/upsert',receiptBooking()).status,400);
  if(!(n&&p))assert.equal(request('POST','/api/buchungen/upsert',{...book({text:'ABC'}),belegposition:'1'}).status,400);
  const stored=S.ladeAbschluss('2025').buchungen[0];assert.equal(stored.belegnummer,'0017001');assert.equal(stored.belegposition,'7654321');
 }
 const fixed=S.ladeAbschluss('2025');fixed.buchungen[0].fest=true;K.fortschreiben(fixed.buchungen);S.speichereAbschluss(fixed);const hash=fixed.buchungen[0].hash;
 for(const [n,p] of receiptMatrix){J.json(fixed,receiptOptions(n,p));assert.equal(K.pruefe(fixed.buchungen).ok,true);assert.equal(fixed.buchungen[0].hash,hash);}
}));

test('Buchungsvorlagen: optionaler HOCON-Schalter, unabhängige Suche und Erhaltung gespeicherter Vorlagen',()=>withStore(()=>{
 const dir=temp(),file=path.join(dir,'local.conf');
 try {
  fs.writeFileSync(file,'');
  const defaults=Config.load(['--config',file],{});
  assert.equal(Config.frontend(defaults).features['booking-templates'],true);
  let u=S.ladeUnternehmen('standard');
  const saved=[{name:'Monatsgebühr',text:'Gebühr',soll:'6855',haben:'1830',betrag:5,wiederkehrend:{takt:'monatlich',letzteAusfuehrung:'2025-01-15'}}];
  u.eigeneVorlagen=saved;S.speichereUnternehmen(u,'standard');
  fs.writeFileSync(file,'features.booking-templates = false');
  const disabled=Config.load(['--config',file],{});
  assert.equal(Config.frontend(disabled).features['booking-templates'],false);
  assert.equal(Config.frontend(disabled).features['booking-search'],false);
  assert.deepEqual(S.ladeUnternehmen('standard').eigeneVorlagen,saved);
  assert.equal(Config.frontend(Config.load(['--config',file,'--set','features.booking-templates=true'],{})).features['booking-templates'],true);
  assert.deepEqual(S.ladeUnternehmen('standard').eigeneVorlagen,saved);
  assert.throws(()=>Config.load(['--config',file,'--set','features.booking-templates="false"'],{}),/Falscher Typ/);
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
}));

test('Sammellöschung und pinke Buttons: unabhängige optionale Schalter, standardmäßig aus',()=>{
 for(const bulk of [false,true])for(const pink of [false,true]){
  const c=Config.load(['--set','features.bulk-delete-bookings='+bulk,'--set','features.light-pink-buttons='+pink],{});
  assert.equal(Config.frontend(c).features['bulk-delete-bookings'],bulk);
  assert.equal(Config.frontend(c).features['light-pink-buttons'],pink);
 }
 const d=Config.frontend(Config.load([],{})).features;
 assert.equal(d['bulk-delete-bookings'],false);assert.equal(d['light-pink-buttons'],false);
 assert.throws(()=>Config.load(['--set','features.bulk-delete-bookings="true"'],{}),/Falscher Typ/);
 assert.throws(()=>Config.load(['--set','features.light-pink-buttons="true"'],{}),/Falscher Typ/);
});
test('Sammellöschung: exakt löschbare Einträge, unveränderte feste Buchungen und Reihenfolge, leere Auswahl',()=>{
 const fixed1=book({id:'f1',fest:true}),fixed2=book({id:'f2',fest:true,belegnummer:'42',belegposition:'2'});
 const draft1=book({id:'d1'}),draft2=book({id:'d2',fest:false});
 const all=[fixed1,draft1,fixed2,draft2];K.fortschreiben(all);const before=JSON.stringify(all);
 assert.deepEqual(all.filter(P.canDelete),[draft1,draft2]);
 const result=P.deleteBookings(all,all);assert.deepEqual(result.removed,[draft1,draft2]);assert.deepEqual(result.bookings,[fixed1,fixed2]);
 assert.equal(K.pruefe(result.bookings).ok,true);assert.equal(JSON.stringify(all),before);
 assert.deepEqual(P.deleteBookings(all,[draft2,fixed1]).bookings,[fixed1,draft1,fixed2]);
 assert.deepEqual(P.deleteBookings(all,[]).bookings,all);
 assert.equal(P.deleteBookings(result.bookings,result.bookings).removed.length,0);
 assert.equal(P.deleteBookings(all,[{...draft1}]).removed.length,0);
});
test('Sammellöschung: Storno-Markierung nur beim Entfernen der letzten Gegenbuchung zurücknehmen',()=>{
 const orig=book({id:'orig',fest:true,storniert:true});
 const rev=book({id:'rev',stornoVon:'orig',soll:orig.haben,haben:orig.soll});
 const rev2=book({id:'rev2',stornoVon:'orig',soll:orig.haben,haben:orig.soll});
 K.fortschreiben([orig]);const hash=orig.hash;
 const result=P.deleteBookings([orig,rev],[orig,rev]);assert.equal(result.bookings.length,1);assert.equal(result.bookings[0].storniert,false);assert.equal(result.bookings[0].hash,hash);assert.equal(K.pruefe(result.bookings).ok,true);assert.equal(orig.storniert,true);
 assert.equal(P.deleteBookings([orig,rev,rev2],[rev]).bookings[0].storniert,true);
 assert.equal(P.deleteBookings([orig,rev,rev2],[rev,rev2]).bookings[0].storniert,false);
 const fixedRev={...rev2,fest:true};K.fortschreiben([orig,fixedRev]);
 const remain=P.deleteBookings([orig,rev,fixedRev],[orig,rev,fixedRev]).bookings;
 assert.deepEqual(remain,[orig,fixedRev]);assert.equal(K.pruefe(remain).ok,true);
});

test('Persistenter Navigationskontext: optionaler Schalter und Frontend-Konfiguration',()=>{
 const key='features.persistent-context';
 assert.equal(Config.load([], {})[key],false);
 assert.equal(Config.frontend(Config.load(['--set',key+'=true'],{})).features['persistent-context'],true);
 assert.throws(()=>Config.load(['--set',key+'="true"'],{}),/Falscher Typ/);
});
test('Navigationskontext: bekannte Seiten, Mandantengrenze und Ersatzseite bei veraltetem Abschluss',()=>{
 const N=require('../public/shared/navigation-context');
 const c={mandantId:'other',abschlussId:'A-2025',view:'buchhaltung'};
 assert.deepEqual(N.normalize(c),c);
 assert.throws(()=>N.normalize({...c,extra:'unexpected'}));
 assert.throws(()=>N.normalize({mandantId:'other',view:'start'}));
 assert.equal(N.resolveMandant(c,[{id:'standard'},{id:'other'}]),'other');
 assert.equal(N.resolveMandant(c,[{id:'standard'}]),null);
 assert.equal(N.resolveView(c,{id:c.abschlussId,art:'JAHRESABSCHLUSS'},true),'buchhaltung');
 assert.equal(N.resolveView(c,null,true),'start');
 assert.equal(N.resolveView(c,null,false),'start');
 assert.equal(N.resolveView(c,{id:c.abschlussId,art:'EROEFFNUNGSBILANZ'},true),'start');
 assert.equal(N.resolveView({...c,view:'start'},null,true),'start');
 assert.equal(N.resolveView({...c,view:'kunden'},null),'start');
 assert.equal(N.resolveView({...c,view:'kunden',abschlussId:null},null),'kunden');
 assert.equal(N.resolveView(c,{id:c.abschlussId,mandantId:'standard',art:'JAHRESABSCHLUSS'}),'start');
 assert.equal(N.resolveView(c,{id:'wrong',art:'JAHRESABSCHLUSS'}),'start');
 assert.equal(N.resolveView({...c,view:'assistent'},{id:c.abschlussId,art:'JAHRESABSCHLUSS'}),'start');
 assert.equal(N.resolveView(c,{id:c.abschlussId,art:'unknown'}),'start');
 assert.equal(N.resolveView(null,null),'start');
 for(const invalid of [{...c,view:'unknown'},{...c,abschlussId:null},{...c,mandantId:'../bad'},{...c,abschlussId:'..'},null,[]])assert.throws(()=>N.normalize(invalid));
 for(const view of ['start','stammdaten','kunden','anlagen','verfahrensdoku','fristen','hilfe','glossar','beschluesse'])assert.equal(N.normalize({...c,abschlussId:null,view}).view,view);
 for(const view of ['editor','assistent','druck','ebilanz','offenlegung','steuer','buchhaltung','rechnungen','ustva','bwa','kapst'])assert.equal(N.normalize({...c,view}).view,view);
});
test('Navigationskontext: separate UTF-8-JSON-Datei, atomarer Austausch und keine Veränderung der Buchhaltungsdaten',()=>withStore(()=>{
 const N=require('../lib/navigation-context');const dir=S.getDataDir();const file=path.join(dir,'navigation-context.json');
 const before=S.ladeAbschluss('2025','standard');
 assert.equal(N.read(),null);assert.equal(fs.existsSync(file),false);
 const c={mandantId:'standard',abschlussId:'2025',view:'buchhaltung'};
 assert.deepEqual(N.save(c),c);assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),c);assert.deepEqual(N.read(),c);
 assert.throws(()=>N.save({...c,view:'invalid'}));assert.deepEqual(N.read(),c);
 const second={mandantId:'standard',abschlussId:'2025',view:'steuer'};N.save(second);assert.deepEqual(N.read(),second);
 assert.equal(fs.readdirSync(dir).filter(f=>f.startsWith('navigation-context.json.tmp')).length,0);
 const warn=console.warn;try{console.warn=()=>{};for(const bad of ['{broken','null','[]','{}',JSON.stringify({...c,view:'unknown'}),JSON.stringify({...c,extra:true}),JSON.stringify({mandantId:'standard',view:'start'}),Buffer.from([0xff])]) {fs.writeFileSync(file,bad);assert.equal(N.read(),null);}}finally{console.warn=warn;}
 assert.deepEqual(S.ladeAbschluss('2025','standard'),before);
}));
test('Navigationskontext HTTP-Handler: deaktiviert ohne Dateizugriff, aktiv mit GET/PUT und Fehlercodes',()=>withStore(()=>{
 const N=require('../lib/navigation-context');const file=path.join(S.getDataDir(),'navigation-context.json');
 function call(method,enabled,body,err){let result;const res={setHeader(k,v){assert.equal(k,'Cache-Control');assert.equal(v,'no-store');}};
  N.handle({method},res,{'features.persistent-context':enabled},(_r,status,value)=>{result={status,value};},(_req,cb)=>cb(err,body));return result;
 }
 const c={mandantId:'standard',abschlussId:'2025',view:'buchhaltung'};
 assert.equal(call('PUT',false,c).status,404);assert.equal(call('GET',false).status,404);assert.equal(fs.existsSync(file),false);
 assert.deepEqual(call('GET',true),{status:200,value:{context:null}});
 assert.deepEqual(call('PUT',true,c),{status:200,value:{context:c}});
 assert.deepEqual(call('GET',true),{status:200,value:{context:c}});
 assert.equal(call('PUT',true,{...c,view:'unknown'}).status,400);
 assert.equal(call('PUT',true,null,Error('invalid JSON')).status,400);assert.equal(call('POST',true,c).status,405);
 assert.equal(call('PUT',false,{...c,view:'steuer'}).status,404);assert.deepEqual(N.read(),c);
}));
