var backupWarteschlange=Promise.resolve();
function schreibeBackup(handle) {
  function ausfuehren(){return schreibeAktuellenStand(handle);}
  if(navigator.locks&&navigator.locks.request)return navigator.locks.request('openbilanz-backup',ausfuehren);
  var lauf=backupWarteschlange.then(ausfuehren,ausfuehren);
  backupWarteschlange=lauf.catch(function(){});
  return lauf;
}
function schreibeAktuellenStand(handle) {
  var stand;
  return Store.leseSnapshot().then(function (snap) {
    stand=snap.stand;
    delete snap.stand;
    return OBZ.packen(snap, SitzungsPasswort);
  }).then(function (bytes) {
    return FileIO.exportieren(bytes, 'openbilanz-backup.obz', handle);
  }).then(function (neuHandle) {
    if (!neuHandle) return false;
    BackupHandle = neuHandle;
    return Store.markiereExport(stand);
  });
}

/* Explizites Sichern über den Knopf in der Seitenleiste. */
function exportiereBackup() {
  if (BackupHandle) {
    schreibeBackup(BackupHandle).then(function (ok) {
      aktualisiereBackup(); hinweisToast(ok ? 'Backup gespeichert.' : 'Download gestartet. Bitte Datei prüfen.');
    }, fehlerToast);
    return;
  }
  dialogBackupPasswort(function (pw) {
    SitzungsPasswort = pw || null;
    schreibeBackup(null).then(function (ok) {
      aktualisiereBackup(); hinweisToast(ok ? 'Backup gespeichert.' : 'Download gestartet. Bitte Datei prüfen.');
    }, fehlerToast);
  });
}

function dialogBackupPasswort(weiter) {
  dialog('<h3>Backup speichern</h3>' +
    '<p class="karte-hint">Die Sicherungsdatei (.obz) kann optional mit einem ' +
    'Passwort geschützt werden. Ohne Passwort wird sie als lesbares JSON ' +
    'gespeichert. Nach einem Neuladen wählst du Datei und Passwort erneut.</p>' +
    feldWrap('Passwort', 'optional',
      '<input type="password" id="bpPw" autocomplete="new-password">') +
    '<div class="box box-warn"><b>Hinweis</b>Ein vergessenes Passwort kann nicht ' +
    'wiederhergestellt werden.</div>' +
    '<div class="btn-reihe"><button class="btn btn-pri" id="bpOk">Datei wählen &amp; sichern</button>' +
    '<button class="btn" id="bpAb">Abbrechen</button></div>');
  document.getElementById('bpAb').onclick = dialogZu;
  document.getElementById('bpOk').onclick = function () {
    var pw = document.getElementById('bpPw').value;
    dialogZu();
    weiter(pw);
  };
}
