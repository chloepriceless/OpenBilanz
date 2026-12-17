'use strict';
// Bewusst begrenzter HOCON-Teilumfang: Objekte, Punktpfade, skalare Werte,
// Kommentare. Keine includes, Substitutionen, Arrays oder Konkatenation.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
function parse(src) {
  const tokens = []; let i = 0;
  while (i < src.length) {
    const s = src.slice(i); let m;
    if ((m = /^(?:\s+|#[^\n]*|\/\/[^\n]*)/.exec(s))) { i += m[0].length; continue; }
    if ((m = /^(?:"(?:[^"\\]|\\.)*"|[{}=:,]|[A-Za-z0-9_.-]+)/.exec(s))) { tokens.push(m[0]); i += m[0].length; continue; }
    throw Error('Nicht unterstützte HOCON-Syntax bei: ' + s.slice(0, 40));
  }
  let p = 0; const result = Object.create(null);
  function object(prefix, nested) {
    while (p < tokens.length) {
      let k = tokens[p++]; if (k === ',') continue;
      if (k === '}') { if (!nested) throw Error('Unerwartete }'); return; }
      if (!/^[\w.-]+$/.test(k)) throw Error('Ungültiger Schlüssel: ' + k);
      k = prefix + k;
      if (tokens[p] === '=' || tokens[p] === ':') p++;
      if (tokens[p] === '{') { p++; object(k + '.', true); continue; }
      let v = tokens[p++]; if (v === undefined || /^[{}=:,]$/.test(v)) throw Error('Wert fehlt: ' + k);
      if (v[0] === '"') v = JSON.parse(v);
      else if (v === 'true' || v === 'false' || v === 'null') v = JSON.parse(v);
      else if (/^-?\d+(?:\.\d+)?$/.test(v)) v = Number(v);
      else v = String(v);
      result[k] = v;
    }
    if (nested) throw Error('Fehlende }');
  }
  if (tokens[0] === '{') { p++; object('', true); if (p !== tokens.length) throw Error('Unerwartete Tokens'); } else object('', false);
  return result;
}
function load(argv = process.argv.slice(2), env = process.env) {
  const defaults = parse(fs.readFileSync(path.join(root, 'config/reference.conf'), 'utf8'));
  const ix = argv.indexOf('--config');
  if (ix >= 0 && !argv[ix + 1]) throw Error('--config benötigt Dateipfad');
  const local = ix >= 0 ? path.resolve(argv[ix+1]) : path.join(root, 'config/openbilanz.conf');
  const c = Object.assign(Object.create(null), defaults);
  if (fs.existsSync(local)) Object.assign(c, parse(fs.readFileSync(local, 'utf8')));
  else if (ix >= 0) throw Error('Konfiguration fehlt: ' + local);
  if (env.PORT !== undefined) c['server.port'] = Number(env.PORT);
  if (env.HOST !== undefined) c['server.host'] = env.HOST;
  if (env.OPENBILANZ_UNSAFE_NETWORK !== undefined) c['server.unsafe-network'] = env.OPENBILANZ_UNSAFE_NETWORK === '1';
  if (env.EBILANZ_TAXONOMIE) c['ebilanz.taxonomy.package'] = env.EBILANZ_TAXONOMIE;
  if (env.OPENBILANZ_API_TOKEN) c['api.token'] = env.OPENBILANZ_API_TOKEN;
  // --set 'pfad = wert' überschreibt lokale Datei und Umgebung.
  for(let i=0;i<argv.length;i++) if(argv[i]==='--set'){if(!argv[i+1])throw Error('--set benötigt Schlüssel = Wert');Object.assign(c,parse(argv[++i]));}
  for (const k of Object.keys(c)) {
    if (!Object.hasOwn(defaults,k)) throw Error('Unbekannter Konfigurationsschlüssel: ' + k);
    if (defaults[k] === null ? !(c[k] === null || typeof c[k] === 'string') : typeof c[k] !== typeof defaults[k]) throw Error('Falscher Typ: ' + k);
  }
  for (const [k,min,max] of [['server.port',1,65535],['booking-search.max-results',1,10000],['ebilanz.validation.timeout-seconds',1,3600]]) if (!Number.isInteger(c[k]) || c[k]<min || c[k]>max) throw Error('Ungültiger Wert: '+k);
  if (!['windows-1252','utf-8','iso-8859-1','utf-16le','utf-16be','auto'].includes(c['datev.import.encoding'])) throw Error('Unbekannte DATEV-Kodierung');
  if (!require('../public/shared/date-ui').formats.includes(c['display.date-format'])) throw Error('Unbekanntes Datumsformat: display.date-format');
  if (c['api.enabled'] && (!c['api.token'] || c['api.token'].length < 24)) throw Error('API benötigt ein Geheimnis mit mindestens 24 Zeichen');
  for (const k of ['storage.data-directory','ebilanz.taxonomy.directory','ebilanz.taxonomy.package']) if(c[k]) c[k]=path.resolve(root,c[k]);
  c['python.executable'] ||= process.platform === 'win32' ? 'python' : 'python3';
  // A receipt position is only meaningful with receipt numbers enabled.
  if (!c['features.receipt-number']) c['features.receipt-position'] = false;
  return Object.freeze(c);
}
let instance;
function get() { return instance ||= load(); }
function frontend(c=get()) { return { features: Object.fromEntries(Object.keys(c).filter(k=>k.startsWith('features.')).map(k=>[k.slice(9),c[k]])), maxResults:c['booking-search.max-results'], datevEncoding:c['datev.import.encoding'], dateFormat:c['display.date-format'] }; }
module.exports={parse,load,get,frontend};
