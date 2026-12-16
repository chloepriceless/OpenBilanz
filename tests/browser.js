/* Optionaler End-to-End-Test mit Playwright und Chromium. Nutzt ausschließlich
 * ein frisches Browserprofil und ein temporäres Datenverzeichnis. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
/* Gemeinsame Fachlogik aus v3/packages/fachlogik/ nach public/shared/ spiegeln,
 * bevor public/ ausgeliefert wird (siehe tools/sync-fachlogik.js). */
require('../tools/sync-fachlogik.js').sync();

async function pruefe(browser, website, url) {
  const page = await browser.newPage({ locale: 'de-DE', viewport: { width: 1366, height: 900 } });
  page.setDefaultTimeout(6000);
  const fehler = [];
  page.on('pageerror', e => fehler.push(e.message));
  let ohneExport = false;
  page.on('dialog', d => !ohneExport && d.message().includes('dauerhaft gesperrt') ? d.dismiss() : d.accept());
  const klick = selector => page.locator(selector).click();
  const feld = (selector, wert) => page.locator(selector).fill(wert);
  const sichtbar = selector => page.locator(selector).waitFor({ state: 'visible' });
  await page.route('**/rechtliche-links.json', route => route.fulfill({
    json: {links:[{text:'Impressum',url:'/impressum'},{text:'Fehler',url:'javascript:alert(1)'}]}
  }));
  await page.goto(url);
  await sichtbar('#rechtlicheLinks a');
  assert.equal(await page.getAttribute('#rechtlicheLinks a','href'), '/impressum');
  assert.equal(await page.locator('#rechtlicheLinks a').count(),1);
  await sichtbar('#weiter');
  assert.equal(await page.textContent('#modus'), website ? 'Im Browser' : 'Selbsthosting');
  await klick('#beispiel');
  await sichtbar('#beispielHinweis');
  await sichtbar('#verlauf');
  assert.equal(await page.locator('[data-monat]').count(),12);
  await klick('[data-monat$="-11"]');
  await sichtbar('#journalMonat');
  assert.match(await page.inputValue('#journalMonat'), /-11$/);
  await page.selectOption('#journalSort', 'betrag');
  assert.equal(await page.locator('#journal tbody tr:visible').count(),12);
  await page.locator('[data-bu-edit]:visible').first().click();
  assert.equal(await page.inputValue('#bueText'),'Designauftrag 11/10');
  await feld('#bueText','Geänderter Beispielsatz');
  await klick('#bueOk');
  await sichtbar('#journal td:text-is("Geänderter Beispielsatz")');
  await klick('[data-bereich=salden]');
  await sichtbar('#salden');
  await klick('[data-bereich=buchen]');
  assert.equal(await page.inputValue('#journalSort'),'betrag');
  await klick('[data-akt=neu]');
  await page.selectOption('#naArt', 'EROEFFNUNGSBILANZ');
  await klick('#naOk');
  await klick('[data-assi-formular]');
  await sichtbar('#edSpeichern');
  assert.equal(await page.locator('[data-bereich=guv]').count(),0);
  await klick('[data-bereich=bilanz]');
  await klick('#chkErkl');
  await sichtbar('.bilanz-seiten');
  await page.selectOption('#abschlussWahl', 'beispiel');
  await sichtbar('[data-bereich=guv]');
  await klick('#beenden');
  await sichtbar('#weiter');
  await klick('#startTour');
  await klick('#obSkip');
  await sichtbar('[data-u=name]');
  await feld('[data-u=name]', 'Test & Prüfung GmbH');
  await feld('[data-u=gruendungsdatum]', '2025-01-03');
  await klick('#stammSpeichern');
  await page.selectOption('#naArt', 'JAHRESABSCHLUSS');
  await feld('#naJahr', '2026');
  await klick('#naOk');
  await sichtbar('#edSpeichern');
  await klick('[data-bereich=bilanz]');
  const wert = page.locator('[data-werte=aktiva]').first();
  await wert.fill('42,50');
  await klick('[data-bereich=guv]');
  await sichtbar('#guvBox');
  await klick('[data-bereich=pruefung]');
  await sichtbar('#pruefMeldungen');
  await klick('[data-bereich=bilanz]');
  assert.equal(await wert.inputValue(),'42,50');
  await wert.fill('');
  await klick('[data-bereich=daten]');
  if (!website) {
    await page.route('**/api/abschluss?*', route =>
      route.fulfill({ status: 507, json: { fehler: 'Speicher voll' } }), { times: 1 });
    await feld('[data-pfad=bezeichnung]', 'Testabschluss');
    await klick('[data-sub=buchhaltung]');
    await sichtbar('#erneut');
    assert.match(await page.innerText('#dialog'), /Speicher voll/);
    await klick('#erneut');
  } else await klick('[data-sub=buchhaltung]');
  await sichtbar('#buAdd');
  for (const text of ['Miete', 'Nebenkosten']) {
    await feld('#buBetrag', '125,50');
    await feld('#buText', text);
    for (const [id, nr] of [['#buSoll', '6310'], ['#buHaben', '1800']]) {
      await page.focus(id);
      await page.selectOption(id, nr);
    }
    await klick('#buAdd');
    await sichtbar('#journal td:text-is("' + text + '")');
  }
  await feld('#journalSuche', 'neben 1800');
  assert.equal(await page.locator('#journal tbody tr:visible').count(), 1);
  await klick('[data-bu-edit]:visible');
  await feld('#bueBetrag', '137,13');
  await klick('#bueOk');
  await sichtbar('#journal td:text-is("137,13")');
  assert.equal(await page.inputValue('#journalSuche'), 'neben 1800');
  const download = page.waitForEvent('download');
  await klick('[data-bereich=export]');
  await klick('#journalCsv');
  const csv = fs.readFileSync(await (await download).path(), 'utf8');
  assert.ok(csv.includes('Miete') && csv.includes('Nebenkosten'));
  await klick('[data-view=start]');
  await sichtbar('[data-journal]');
  assert.match(await page.textContent('[data-ziel=offen]'), /2 von 2/);
  await klick('[data-ziel=offen]');
  await klick('[data-journal]');
  await sichtbar('#journalStatus');
  assert.equal(await page.inputValue('#journalStatus'), 'offen');
  await klick('#buFest');
  await sichtbar('#buPruef');
  await klick('#filterReset');
  assert.equal(await page.locator('[data-bu-edit]').count(), 0);
  await klick('#buPruef');
  await sichtbar('#pruefErgebnis .box-gut');
  await klick('[data-sub=ebilanz]');
  const xmlDownload = page.waitForEvent('download');
  await klick('#dlInstanz');
  assert.match(fs.readFileSync(await (await xmlDownload).path(), 'utf8'), /xbrli:xbrl/);
  if (website && fs.existsSync(path.join(root,'public/taxonomie/taxonomie.zip')) &&
      fs.existsSync(path.join(root,'public/pyodide/pyodide.js')) && fs.existsSync(path.join(root,'public/wheels/wheels.json'))) {
    await klick('#valArelleBtn');
    await page.locator('#valErgebnis .arelle-log, #valErgebnis .m-fehler').waitFor({timeout: 90000});
    const ergebnis = await page.innerText('#valErgebnis');
    console.log(ergebnis.slice(0,1200));
    assert.match(ergebnis, /Strukturell gültig/);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await klick('#menue');
  await klick('[data-view=fx]');
  await feld('#fxBetrag','1.000,00');
  await feld('#fxBuchwert','900');
  await feld('#fxKurs','0.925');
  assert.match(await page.innerText('#fxErgebnis'), /925,00/);
  await klick('#suche');
  await feld('#palQuery','1800');
  await page.press('#palQuery','Enter');
  assert.equal(await page.inputValue('#hilfeKontoSuche'), '1800');
  if (website) {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.context().setOffline(true);
  }
  await page.reload();
  await sichtbar('[data-journal]');
  assert.match(await page.textContent('[data-ziel=offen]'), /0 von 2/);
  if (!website) assert.match(await page.textContent('.abschluss-link'), /Testabschluss/);
  await klick('[data-journal]');
  await sichtbar('#journal td:text-is("137,13")');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.context().setOffline(false);
  await klick('#menue');
  await klick('#mandantNeu');
  await feld('#nmName', 'Test Zwei');
  await klick('#nmOk');
  await feld('[data-u=name]', 'Zweite Firma');
  await klick('#stammSpeichern');
  await klick('#naAbbruch');
  await klick('#menue');
  await klick('[data-view=stammdaten]');
  await klick('#loeschToggle');
  await klick('#datenReset');
  await sichtbar('#weiter');
  await klick('#menue');
  await page.selectOption('#mandantWahl','standard');
  await sichtbar('[data-journal]');
  assert.match(await page.textContent('h1'), /Test & Prüfung/);
  await page.goto(url + '?beispiel');
  await sichtbar('#verlauf');
  assert.match(await page.textContent('h1'), /Hafenblick/);
  await klick('#beenden');
  await sichtbar('[data-journal]');
  assert.match(await page.textContent('h1'), /Test & Prüfung/);
  assert.match(await page.textContent('[data-ziel=offen]'), /0 von 2/);
  await klick('[data-journal]');
  await sichtbar('#journal');
  // Neue Rechnung inklusive Nummernvergabe und kombinierter Speicherung.
  await page.evaluate(() => {
    S.unternehmen.kunden = [{id:'k1',name:'Testkunde',strasse:'Weg 1',plz:'12345',ort:'Testort'}];
    S.unternehmen.rechnungsAngaben = {name:'Testbetrieb',strasse:'Weg 2',plz:'12345',ort:'Testort',stNr:'123'};
    setView('rechnungen');
  });
  await klick('#arNeu');
  await page.selectOption('[data-r=kundeId]', 'k1');
  for (const f of ['datum','leistungsdatum']) await feld('[data-r='+f+']','2026-12-01');
  await feld('[data-pf=bezeichnung]', 'Montage');
  await page.selectOption('[data-pf=einheit]', 'HUR');
  await feld('[data-pf=menge]', '1.125');
  await feld('[data-pf=einzelpreis]', '80');
  const vorher = await page.evaluate(() => JSON.stringify(S.unternehmen.rechnungsnummern));
  await feld('[data-r=datum]','2027-01-01');
  await klick('#arSenden');
  await feld('[data-r=datum]','2026-12-01');
  await feld('[data-pf=ustSatz]','');
  await klick('#arSenden');
  assert.equal(await page.evaluate(() => JSON.stringify(S.unternehmen.rechnungsnummern)), vorher);
  assert.equal(await page.evaluate(() => S.aktiv.ausgangsrechnungen.length), 0);
  await feld('[data-pf=ustSatz]','19');
  const [warnung] = await Promise.all([page.waitForEvent('dialog'), klick('#arSenden')]);
  assert.match(warnung.message(), /dauerhaft gesperrt/);
  assert.equal(await page.evaluate(() => JSON.stringify(S.unternehmen.rechnungsnummern)), vorher);
  ohneExport = true;
  await klick('#arSenden');
  await sichtbar('[data-ar-edit]');
  const rechnung = await page.evaluate(() => S.aktiv.ausgangsrechnungen[0]);
  assert.equal(rechnung.netto, 90);
  assert.equal(rechnung.fest, true);
  assert.ok(rechnung.nummer && rechnung.buchungId);
  assert.equal(rechnung.ausstellerSnapshot.name, 'Testbetrieb');
  assert.equal(rechnung.kundeSnapshot.name, 'Testkunde');
  // Auch ohne installiertes PDF-Paket müssen fehlende Kontaktdaten vor dem Export auffallen.
  await page.evaluate(() => { ZugferdPdf.istVerfuegbar = async () => true; });
  let downloads = 0;
  page.on('download', () => { downloads++; });
  async function pruefeSperre(meldung) {
    await klick('[data-ar-edit]');
    for (const selector of ['#arXml','#arXmlCii','#arPdf','[data-ar-xml]']) {
      const [dialog] = await Promise.all([page.waitForEvent('dialog'),klick(selector)]);
      assert.match(dialog.message(), meldung);
    }
    await klick('#arClose');
  }
  await pruefeSperre(/Ansprechpartner und Telefonnummer/);
  // Varianten nur als temporäre Anzeige des Testbelegs. Die Speicherung bleibt unverändert.
  for (const fehlt of ['kunde','aussteller']) {
    await page.evaluate(fehlt => {
      const r = S.aktiv.ausgangsrechnungen[0];
      r.ausstellerSnapshot.ansprechpartner = 'Kontakt';
      r.ausstellerSnapshot.telefon = '030 123456';
      r.ausstellerSnapshot.email = fehlt === 'aussteller' ? '' : 'firma@example.org';
      r.kundeSnapshot.email = fehlt === 'kunde' ? '' : 'kunde@example.org';
    }, fehlt);
    await pruefeSperre(/E-Mail-Adressen/);
  }
  assert.equal(downloads, 0);
  await page.reload();
  await klick('[data-journal]');
  await page.waitForFunction(() => window.S?.aktiv?.ausgangsrechnungen?.[0]?.fest);
  assert.equal(await page.evaluate(() => S.aktiv.ausgangsrechnungen[0].nummer), rechnung.nummer);
  assert.deepEqual(fehler, []);
  await page.close();
  console.log(website ? 'Website und Offline-Start OK' : 'Selbsthosting und Speicherwiederholung OK');
}

/* Simuliert ein Update bei noch frischem HTTP-Cache. Während der Installation
 * muss die zweite Version in die Offline-Shell gelangen. Beim Online-Start
 * muss auch ein neuerer Stand auf dem Server erkannt werden. */
async function pruefeUpdate(browser, url, wechsel) {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  try {
    wechsel('alt');
    await page.goto(url + 'shared/version.js');
    wechsel('installation');
    await page.goto(url);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const offlineVersion = await page.evaluate(async () =>
      (await caches.match('./shared/version.js')).text());
    assert.match(offlineVersion, /installation/);
    wechsel('aktuell');
    await page.reload();
    await page.waitForFunction(() => document.getElementById('appVersion').textContent.includes('aktuell'));
    console.log('Update mit bestehendem HTTP-Cache OK');
  } finally {
    wechsel(null);
    await page.close();
  }
}

async function lauf() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'openbilanz-test-'));
  const browser = await chromium.launch();
  let testVersion;
  const statisch = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://localhost').pathname;
    if (testVersion && name === '/shared/version.js') {
      res.writeHead(200, {'Content-Type':'text/javascript', 'Cache-Control':'public, max-age=86400'});
      return res.end('var Version = {app:"' + testVersion + '",commit:"test"};');
    }
    const datei = path.resolve(root, 'public', '.' + (name === '/' ? '/index.html' : name));
    if (!datei.startsWith(path.join(root, 'public') + path.sep)) return res.writeHead(404).end();
    fs.readFile(datei, (err, data) => {
      if (err) return res.writeHead(404).end();
      const typen = {'.wasm':'application/wasm','.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png'};
      res.setHeader('Content-Type', typen[path.extname(datei)] || 'application/json');
      res.end(data);
    });
  });
  let server;
  try {
    await new Promise(resolve => statisch.listen(0, '127.0.0.1', resolve));
    const port = statisch.address().port;
    const url = 'http://127.0.0.1:' + port + '/';
    await pruefeUpdate(browser, url, wert => { testVersion = wert; });
    await pruefe(browser, true, url);
    await new Promise(resolve => statisch.close(resolve));
    server = spawn(process.execPath, ['-e',
      "require('./lib/store').setDataDir(process.argv[1]);require('./server.js')", temp],
      { cwd: root, env: {...process.env, HOST:'127.0.0.1', PORT:String(port)} });
    await new Promise((resolve, reject) => {
      server.stdout.once('data', resolve);
      server.once('exit', () => reject(new Error('Serverstart fehlgeschlagen')));
    });
    await pruefe(browser, false, url);
  } finally {
    if (server) server.kill();
    if (statisch.listening) statisch.close();
    await browser.close();
    fs.rmSync(temp, {recursive:true, force:true});
  }
}
lauf().catch(e => { console.error(e); process.exitCode = 1; });
