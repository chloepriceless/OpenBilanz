/* Navigation preferences, independent of accounting records. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NavigationContext = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var globalViews = ['start','stammdaten','kunden','anlagen','verfahrensdoku','fristen','hilfe','glossar','beschluesse'];
  var closingViews = ['editor','assistent','druck','ebilanz','offenlegung','steuer','buchhaltung','rechnungen','ustva','bwa','kapst'];
  var annualViews = ['offenlegung','steuer','buchhaltung','rechnungen','ustva','bwa','kapst'];
  function validId(id) { return typeof id === 'string' && id.length > 0 && id.length <= 255 && /^[A-Za-z0-9_.-]+$/.test(id) && !/^\.+$/.test(id); }
  function needsClosing(view) { return closingViews.includes(view); }
  function normalize(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 3 || !['mandantId','abschlussId','view'].every(function (key) { return Object.prototype.hasOwnProperty.call(value, key); }) || !validId(value.mandantId)) throw Error('Ungültiger Navigationskontext');
    if (!globalViews.includes(value.view) && !needsClosing(value.view)) throw Error('Unbekannter Navigationsbereich');
    var id = value.abschlussId;
    if ((id !== null && !validId(id)) || (needsClosing(value.view) && id === null)) throw Error('Ungültige Abschluss-ID im Navigationskontext');
    return {mandantId:value.mandantId, abschlussId:id, view:value.view};
  }
  function resolveMandant(context, mandanten) {
    if (!context) return null;
    return mandanten.some(function (m) { return m.id === context.mandantId; }) ? context.mandantId : null;
  }
  function isCompatible(context, closing) {
    if (!context) return false;
    if (context.abschlussId === null) return !needsClosing(context.view);
    if (!closing || closing.id !== context.abschlussId || (closing.mandantId && closing.mandantId !== context.mandantId)) return false;
    if (!['EROEFFNUNGSBILANZ','JAHRESABSCHLUSS'].includes(closing.art)) return false;
    if (closing.art === 'EROEFFNUNGSBILANZ' && annualViews.includes(context.view)) return false;
    if (closing.art !== 'EROEFFNUNGSBILANZ' && context.view === 'assistent') return false;
    return true;
  }
  function resolveView(context, closing) {
    return isCompatible(context, closing) ? context.view : 'start';
  }
  return {normalize:normalize, needsClosing:needsClosing, resolveMandant:resolveMandant, isCompatible:isCompatible, resolveView:resolveView};
});
