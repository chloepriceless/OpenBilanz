'use strict';
// A single, instance-wide preference; never part of a company/closing record.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const Context = require('../public/shared/navigation-context');
function filename() { return path.join(store.getDataDir(), 'navigation-context.json'); }
function read() {
  try { return Context.normalize(JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(fs.readFileSync(filename())))); }
  catch (e) {
    if (e.code !== 'ENOENT') console.warn('Navigationskontext konnte nicht geladen werden: ' + e.message);
    return null;
  }
}
function save(value) {
  const context = Context.normalize(value);
  const file = filename();
  fs.mkdirSync(path.dirname(file), {recursive:true});
  const tmp = file + '.tmp-' + process.pid + '-' + crypto.randomBytes(6).toString('hex');
  try {
    fs.writeFileSync(tmp, JSON.stringify(context, null, 2) + '\n', {encoding:'utf8', mode:0o600});
    fs.renameSync(tmp, file);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
  return context;
}
function handle(req, res, config, sendJSON, leseBody) {
  res.setHeader('Cache-Control', 'no-store');
  if (!config['features.persistent-context']) return sendJSON(res, 404, {fehler:'Persistenter Kontext deaktiviert'});
  if (req.method === 'GET') return sendJSON(res, 200, {context:read()});
  if (req.method !== 'PUT') return sendJSON(res, 405, {fehler:'Methode nicht erlaubt'});
  return leseBody(req, function (e, body) {
    if (e) return sendJSON(res, 400, {fehler:'Ungültige Daten'});
    let context;
    try { context = Context.normalize(body); }
    catch (ex) { return sendJSON(res, 400, {fehler:ex.message}); }
    try { return sendJSON(res, 200, {context:save(context)}); }
    catch (ex) { return sendJSON(res, 500, {fehler:'Navigationskontext konnte nicht gespeichert werden: ' + ex.message}); }
  });
}
module.exports = {read,save,handle};
