// One implementation for v2, the Node services and the Vite bundle.
module.exports = {
  datev: require('../../../public/shared/datev.js'),
  ubl: require('../../../public/shared/xrechnung-ubl.js'),
  calc: require('../../../public/shared/berechnung.js'),
  accounts: require('../../../public/shared/skr04.js'),
  transfer: require('../../../public/shared/kontenabschluss.js'),
  validate: require('../../../public/shared/buchungspruefung.js'),
  audit: require('../../../public/shared/pruefkette.js'),
  tax: require('../../../public/shared/steuer.js'),
  dates: require('../../../public/shared/fristen.js'),
  mt940: require('../../../public/shared/mt940.js'),
  files: require('../../../public/shared/importe.js'),
  backup: require('../../../public/shared/obz.js'),
  migrate: require('../../../public/shared/mandanten-migration.js'),
}
