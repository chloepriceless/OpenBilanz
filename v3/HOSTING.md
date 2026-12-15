# OpenBilanz Tresor · Pilotbetrieb 3.3

**Das Hosting ist im Pilotbetrieb kostenlos.** Die unabhängige Sicherheitsprüfung der aktuellen Version steht noch aus. Die öffentliche Browser-App bleibt ohne Anmeldung verfügbar. Der Tresor hat eigene Schlüssel und einen eigenen Speicher. Es gibt keine automatische Migration.

| Betriebsart | Speicher und Zugriff |
| --- | --- |
| [Browser-App](https://openbilanz.de/app/) | Bisherige lokale Daten im Browserprofil, optional verschlüsselte OB3-Sicherung |
| [Lokaler Tresor](https://openbilanz.de/app/?tresor) | Verschlüsselte Arbeitsstände auf dem Gerät, separater Wiederherstellungsschlüssel |
| OpenBilanz Tresor für Desktop | Verschlüsselte lokale Arbeitsbereiche oder Kopplung mit dem Hosting |
| Tresor-Hosting | Passkeys, getrennte Subdomains, Arbeitsstände auf dem Gerät verschlüsselt, Sicherungen auf dem Server |
| [Privater Server mit MCP](BETRIEB.md) | Eigene Installation mit lesbaren Firmendaten. Für vollständig vertrauenswürdige Umgebungen. |

## Lokal beginnen

Öffne den lokalen Tresor im Browser oder wähle in der Desktop-App **Lokal**. Lege den angezeigten Schlüssel zuerst an einem sicheren Ort außerhalb des Geräts ab und gib ihn zur Kontrolle erneut ein. Läuft die Einrichtung vor dem Anlegen ab, sichere beim Neustart den neu angezeigten Schlüssel. Ein zweites Gerät braucht eine separate OB3-Sicherung und deren Passwort. Wer die Browserdaten löscht, löscht auch den dort gespeicherten Tresor. Der Schlüssel alleine ersetzt die Sicherung nicht.

1. Wähle **Neue Firma** oder **Vorhandene Sicherung importieren**. Für die Übernahme aus der bisherigen App zuerst eine verschlüsselte OB3-Datei erstellen.
2. Wähle Firma und Kalenderjahr. Bei einem Import siehst du vor der Übernahme die lesbaren Arbeitsbereiche. Der gewählte Stand wird als neue Kopie angelegt.
3. Über den Firmennamen oben links kommst du zur Firmenliste. Wechsle dort die Firma oder öffne **Verwalten**.
4. Bei jedem gespeicherten Stand entsteht eine neue Version. Die letzten 20 Versionen lassen sich als getrennte Kopien wiederherstellen. Mit **Verschlüsselte OB3-Datei sichern** erstellst du eine externe Sicherung.
5. Über das Schild sperrst du den Tresor. Nach zehn Minuten ohne Eingabe wird er bei der nächsten Prüfung gesperrt. Ungespeicherte Eingaben bleiben nur im Arbeitsspeicher und gehen beim Sperren verloren.

## Anbieter und Kunden

**Anbieter.** Melde dich auf der Verwaltungssubdomain mit dem einmaligen Einrichtungscode an und registriere einen Passkey. Hinterlege einen zweiten unabhängigen Passkey unter **Passkeys und Geräte**. In der Anbieteransicht kannst du Organisationen anlegen, Monatspreise und Zahlungsstände manuell pflegen, pausieren und reaktivieren. Löschen erfordert eine Pause und die Bestätigung der Subdomain. Die Ansicht zeigt Vertragsdaten, Speicherverbrauch und technische Kennungen. Es gibt keine Funktionen zur automatischen Abbuchung oder zum Anmelden als Kunde.

**Kunden.** Im Pilotbetrieb [registrieren sich Interessenten selbst](https://anmelden.kunden.openbilanz.de/). Bei der [Selbstregistrierung](#selbstregistrierung-im-pilotbetrieb) erhalten sie sofort ihre Subdomain und ihren Einmalcode. Nur bei manueller Anlage übermittelst du die Adresse und den 24 Stunden gültigen Einmalcode selbst. Erst bei der Kundeneinrichtung erzeugt deren Gerät den zufälligen Wiederherstellungsschlüssel. Der Kunde bestätigt, dass er diesen unabhängig aufbewahrt hat, und registriert einen Passkey. Über **Einmalcode verwenden** beginnt ausschließlich die Einrichtung.

**Vom Mac aufs Handy.** Öffne auf dem bereits entsperrten Gerät **Firmen und Konto → Meine Firmen → Passkeys und Geräte → Für weitere Geräte freigeben**. Öffne anschließend auf dem Handy dieselbe Kundenadresse und wähle unter **Mit Passkey anmelden** denselben persönlichen Passkey. Der Netzwerkzugang muss auch dort erlaubt sein. Auf beiden Geräten muss der Passwortmanager für diesen Passkey die WebAuthn-Erweiterung PRF bereitstellen. Falls die Funktion fehlt, verwende den 43 Zeichen langen Wiederherstellungsschlüssel. Auch automatisches Ausfüllen aus einem Passwortmanager ist möglich.

**Schlüsselkopien.** Bei der Einrichtung kannst du die lokale Kopie und die Freigabe für weitere Geräte einzeln auswählen. Für die Freigabe verschlüsselt der Browser den Schlüssel mit einem vom Passkey abgeleiteten Schlüssel. Der Dienst speichert die verschlüsselte Kopie beim jeweiligen Passkey. Abrufen kann sie die zugehörige Websitzung. Entferne sie bei Bedarf unter **Passkeys und Geräte**. Lokale Kopien, bestehende Sitzungen und ältere Sicherungen bleiben davon unberührt. Beende bei Geräteverlust die Sitzungen und entferne den betroffenen Passkey von einem anderen registrierten Passkey aus. Bewahre deinen Wiederherstellungsschlüssel unabhängig auf.

**Direkt starten.** Nach der Anmeldung öffnet sich das einzige oder zuletzt verwendete freigegebene Firmenjahr. Im Browser wird dafür pro Konto eine technische Kennung gespeichert. Wenn die Auswahl fehlt oder der Zugriff entzogen wurde, erscheint die Firmenübersicht. Über den Firmennamen kommst du zurück. Unter **Meine Firmen** lässt sich der Direktstart für diesen Browser abstellen.

**Team einrichten.** Das erste Konto ist das Inhaberkonto. Nur dieses Konto kann unter **Meine Firmen → Team** Personen einladen, sperren, entfernen oder ihren Zugang erneuern. Übermittle den Einmalcode und den persönlichen Schlüssel über getrennte, geprüfte Kanäle. Für Teamkonten benötigt der Anbieter weder Namen noch E-Mail-Adressen. Die Zuordnung der Kontokürzel verwaltet der Kunde.

**Solo und Business.** Alle Personen können in allen Firmen und Jahren arbeiten, Belege hochladen, Rechnungen erstellen, buchen und freigeben. Das gilt auch im Pilotbetrieb und bei Verträgen ohne zugeordneten Tarif. Neue Firmen, importierte Sicherungen und wiederhergestellte Kopien stehen dem ganzen Team zur Verfügung. Das Inhaberkonto verwaltet den Vertrag, die Sicherheit des Tresors und das Anlegen und Wiederherstellen von Firmenjahren.

**Professional.** Neue Teamkonten starten ohne Firmenzugriff. Unter **Verwalten → Firmenrechte** wählt der Inhaber für jede Person und jedes Firmenjahr **Kein Zugriff**, **Lesen**, **Lesen und Entwürfe vorschlagen** oder **Voller Arbeitszugriff**. Vorschläge erscheinen verschlüsselt unter **Meine Firmen → Teamvorschläge**. Der Inhaber prüft sie und übernimmt sie in den Posteingang oder lehnt sie ab. Erst der reguläre Freigabeschritt im Posteingang verbucht einen Entwurf. Der Absender kann Vorschläge zurückziehen.

**Bestehende Freigaben.** Ältere Einschränkungen bleiben bei einem Update oder Tarifwechsel erhalten. Prüfe vor **Teamzugriff aktualisieren**, ob alle aktiven und eingeladenen Konten sämtliche Firmen sehen und bearbeiten dürfen. Entferne vorher nicht mehr benötigte Konten. Bei einer Änderung der Freigaben verfallen offene Vorschläge der betroffenen Firma. Wenn die Aktualisierung unterbrochen wurde, öffne **Meine Firmen** erneut und aktualisiere die verbleibenden Freigaben.

**Zugang entziehen.** **Konto entfernen** sperrt zuerst den Zugang und beendet die Sitzungen. Anschließend erneuert das Gerät die betroffenen Firmenschlüssel und entfernt das Konto. Bei einer Unterbrechung bleibt der Zugang gesperrt. Wiederhole die Entfernung nach dem nächsten Entsperren. Bereits kopierte Daten bleiben beim Empfänger. Ein erneut ausgestellter Einmalcode ersetzt bei seiner Einlösung die bisherigen Passkeys, der Wiederherstellungsschlüssel bleibt gleich. Bei Verlust eines persönlichen Schlüssels Freigaben entziehen und ein neues Teamkonto anlegen. Ein verlorener Inhaberschlüssel lässt sich durch den Anbieter nicht ersetzen.

**Desktop verbinden.** Wähle **Hosting** und trage die Kundendomain ohne Protokoll ein. Gib den angezeigten Kopplungscode im bereits angemeldeten Browser unter **Passkeys und Geräte** ein. Bestätige nur Codes vom eigenen Gerät. Innerhalb von 90 Sekunden kann die Desktop-App die einmalige Freigabe einlösen. Zum Entschlüsseln braucht sie zusätzlich den persönlichen Schlüssel. Der Client akzeptiert die festgelegten OpenBilanz-Kundendomains und den lokalen Testport. Die Verwaltung bleibt im Browser.

**Zusammenarbeit.** Im Hostingmodus benötigt das Speichern eine Verbindung. Der Client prüft etwa alle 15 Sekunden, ob ein neuerer Stand vorhanden ist. Bei parallelen Änderungen stoppt der Server den veralteten Schreibversuch. Eingaben sichern und den aktuellen Stand laden. Es gibt keine automatische Zusammenführung. Offline kann man mit einem eigenen lokalen Tresor arbeiten. Ein späterer Import erzeugt eine Kopie.

## Eigene Adresse für die Anmeldung

Als Inhaber im gehosteten Browser unter **Meine Firmen → Eigene Domain** eine eigene Subdomain wie `buchhaltung.firma.de` eintragen. Das Formular zeigt die vollständigen DNS-Namen und die individuellen Werte an.

| Typ | Name in der Zone `firma.de` | Wert |
| --- | --- | --- |
| CNAME | `buchhaltung` | Zufällige Kundenadresse aus der Anzeige, ohne Protokoll oder Pfad |
| TXT | `_openbilanz.buchhaltung` | Vollständiger Wert aus der Anzeige einschließlich `openbilanz=` |

Nur DNS verwenden, ohne vorgeschalteten Proxy. **DNS prüfen und aktivieren** wählen. Beide Einträge müssen eindeutig sein und bestehen bleiben. DNS-Verteilung und Zertifikatsausstellung können dauern. Die Adresse kann in [öffentlichen Zertifikatsprotokollen](https://certificate.transparency.dev/howctworks/) sichtbar werden.

Öffne danach die eigene HTTPS-Adresse ohne Pfad oder Suchparameter. Der Dienst prüft Netzwerkfreigabe und DNS und sendet eine temporäre Weiterleitung zur Kundenadresse. Anmeldung, Passkeys und Desktop-Kopplung bleiben dort. Bei fehlgeschlagener DNS-Prüfung lässt sich die Kundenadresse weiter direkt aufrufen. Unter **Domain entfernen** zuerst die Weiterleitung beenden und anschließend beide DNS-Einträge löschen. Pro Organisation ist eine eigene Adresse möglich.

## Netzwerkzugriff

Der Betreiberzugang liegt auf einer eigenen Domain, beispielsweise `portal.openbilanz.de`. Er ist auf die einzelne konfigurierte öffentliche IP und einen Passkey beschränkt. Der Einmalcode zur Registrierung ist 24 Stunden gültig. Plane bei wechselnden IP-Adressen einen gesicherten Wartungszugang zum Server ein.

Pro Kunde erzeugt das Portal einen kryptografisch zufälligen Namen mit 128 Bit unter `kunden.openbilanz.de`. Bestehende Namen bleiben gültig. [Öffentliche Zertifikatsprotokolle](https://certificate.transparency.dev/howctworks/) können die Namen sichtbar machen. Der Kunde teilt für die Ersteinrichtung eine öffentliche IP, ein CIDR-Netz oder einen eigenen DynDNS-Namen mit. Nach der Anmeldung verwaltet der Inhaber im Browser unter **Meine Firmen → Netzwerkzugriff** bis zu 32 Einträge. Bei IPv4 und IPv6 sind Einzeladressen und Netzadressen mit Präfix möglich. Die Angabe /0 ist gesperrt. Für einen IPv6-Zugang muss auch das Hosting über IPv6 erreichbar sein. Beim lokalen Test die tatsächlich verwendete Loopback-Adresse eintragen.

**Wechselnde IP.** Der Kunde richtet beim Router einen eigenen DynDNS-Namen ein und hält ihn aktuell. In OpenBilanz genügt der reine Name, zum Beispiel `buero.example.org`. Kein Passwort, Protokoll oder Port. Pro Kunde sind bis zu vier Namen zulässig. Der Dienst fragt beim Zugriff den A- bzw. AAAA-Eintrag ab. Nur eine eindeutige öffentliche Adresse pro verwendeter IP-Version zählt. Der lokale Cache berücksichtigt die DNS-Gültigkeit bis maximal 60 Sekunden. Der Router und vorgelagerte DNS-Resolver können einen Wechsel zusätzlich verzögern. Bei einem Fehler nach Ablauf des Caches sperrt die Regel. Andere ausdrücklich freigegebene Regeln bleiben gültig. Nur selbst kontrollierte Namen verwenden und nicht mehr genutzte Einträge entfernen.

**Unterwegs.** Eine VPN-Verbindung mit Internetzugang über das freigegebene Firmennetz ermöglicht den Zugriff vom Handy oder Laptop. Prüfe, dass der Verkehr zur Kundensubdomain über dieses Netz läuft. Ein Beispiel ist ein [VPN mit Internet-Gateway](https://tailscale.com/docs/features/exit-nodes). Das mobile Gerät benötigt zusätzlich den persönlichen Passkey und den Zugang zum Tresor.

Die aktuelle IP muss in der neuen Liste enthalten sein. Vor einem Umzug ein zweites Netz freigeben, dort anmelden und erst danach den alten Eintrag entfernen. Die Regel gilt für alle Firmen auf dieser Subdomain und auch für Desktop-Zugriffe. Offline gespeicherte Kopien bleiben erhalten. Geteilte IP-Adressen ersetzen keine persönliche Authentifizierung.

## Zwischen Gerät und Hosting wechseln

1. **Quelle sichern.** In der lokalen App unter **Datensicherung** oder im Tresor unter **Meine Firmen → Verwalten → Verschlüsselte OB3-Datei sichern** ein eigenes Dateipasswort festlegen. Bei Bedarf zuvor den gewünschten Stand auswählen.
2. **Kopie einlesen.** Auf der Kundensubdomain oder im lokalen Tresor als Inhaber **Vorhandene Sicherung importieren** öffnen, Dateipasswort eingeben und Datei wählen. Für die herkömmliche lokale App **Sicherung einlesen** wählen. Dort bleibt der importierte Arbeitsbereich unverschlüsselt im Browserprofil.
3. **Prüfen.** Firmenjahr, Buchungen, Rechnungen und Belege abgleichen, die Kopie übernehmen und nochmals öffnen. Für jedes Firmenjahr wiederholen. Der Inhalt wird auf dem Gerät geprüft und für das Ziel neu verschlüsselt, sofern dieses ein Tresor ist.
4. **Weiterarbeiten.** Wähle eine führende Kopie und richte gegebenenfalls Teamrechte neu ein. Bereits vorhandene Daten bleiben unverändert. Zwischen den Kopien findet kein automatischer Abgleich statt. Passkeys, Zugänge, Netzregeln, frühere Tresorversionen und ungespeicherte Eingaben werden nicht übertragen. Der Rückwechsel beendet kein Hosting-Abonnement.

Im Hosting hat der verschlüsselte Arbeitsstand weiterhin eine Obergrenze von 24 Millionen Base64url-Zeichen. Neue Stände speichern die Originaldateien separat. Identische Originale werden innerhalb desselben Firmenjahrs und derselben Schlüsselgeneration wiederverwendet. Eine Rechteänderung verpackt die Dateien mit dem neuen Firmenschlüssel. Die verschlüsselten Verweise und die Originalprüfsummen werden beim Laden geprüft. Alte Stände bleiben lesbar. Das Limit beträgt 5 MB je Beleg und 1 GiB für Versionen und Belegobjekte zusammen je Organisation. Die Firmenliste liest nur die verschlüsselte Beschreibung aus dem Stand. Beim Öffnen eines Firmenjahrs werden Originale in Gruppen von bis zu 64 Objekten übertragen und lokal verifiziert. Der verfügbare Arbeitsspeicher begrenzt die praktisch nutzbare Größe. Für die Schlüsselrotation reserviert der Dienst bei regulärer Speicherung den Platz für die größte aktuelle Belegsammlung zuzüglich 25 MB. Ein Entzug von Freigaben darf diese Reserve mitnutzen. Bei mehreren Rotationen nacheinander kann das Limit dennoch erreicht werden. Unreferenzierte Objekte werden beim nächsten Upload nach frühestens 24 Stunden aufgeräumt. Vor dem Update des Tresors alle Clients aktualisieren.

## Hilfe ohne Zugriff auf die Buchhaltung

Der [Fehlerbericht](HANDBUCH.md#fehlerbericht) ist auch ohne Hosting nutzbar. Im Hosting kann der Inhaber zusätzlich eine separate Nachricht für den Support erstellen. Die Vorschau zeigt den freigegebenen Text. Gib vor dem Senden den über einen unabhängigen Kanal übermittelten Fingerabdruck ein. Der Support ermittelt ihn im Verzeichnis der Originalschlüssel mit `node dist/hosting/index.mjs support-fingerprint`. Grundlage ist SHA-256 über den Text von `support.public` ohne Zeilenumbruch, kodiert als Base64url. Verwende erfundene Beispiele. Keine echten Belege, Zugangsschlüssel oder Sicherungen einfügen.

Die Nachricht wird mit einem neuen zufälligen Schlüssel verschlüsselt. Den Nachrichtenschlüssel verpackt der Client mit RSA-OAEP für den öffentlichen Supportschlüssel. Der Support öffnet das Ticket mit seiner lokalen privaten Schlüsseldatei. Nur diesen Empfänger erreicht der lesbare Bericht. Der Kunde kann den Abruf zurückziehen. Nach sieben Tagen endet der Abruf automatisch. Frühere Kopien und Betreiber-Backups können länger bestehen.

## Eigener Pilotbetrieb

Voraussetzungen sind Node.js ab 22.16, pnpm 10.34.10 und ein separates Laufzeitverzeichnis mit restriktiven Rechten. Beginne in `v3/`. Erzeuge das Support-Schlüsselpaar auf einem getrennten, vertrauenswürdigen Rechner. Nur die Datei `support.public` gehört in die Serverkonfiguration.

```sh
pnpm install --frozen-lockfile
pnpm run bundle
umask 077
export OB_VAULT_DOMAIN=localhost
export OB_VAULT_DIR="$PWD/.runtime"
mkdir -p "$OB_VAULT_DIR"
export PORT=13338
node dist/hosting/index.mjs init
node dist/hosting/index.mjs
```

Der Dienst lauscht standardmäßig auf Loopback. Öffne [die lokale Verwaltung](http://verwaltung.localhost:13338/). Der einmalige Einrichtungscode liegt in `bootstrap.txt` und wird beim Einlösen ungültig. Entferne die Datei nach dem sicheren Übertragen. Bei Verlust aller Anbieter-Passkeys stellt `node dist/hosting/index.mjs recover-admin` bei gestopptem Dienst einen neuen Code aus. Der Administrationszugriff auf den Server muss entsprechend geschützt sein.

| Einstellung | Zweck |
| --- | --- |
| `OB_VAULT_DOMAIN` | `localhost` für den isolierten Test oder eigene Basisdomain mit HTTPS |
| `OB_PORTAL_DOMAIN` | Eigene HTTPS-Domain außerhalb der Kundenbasis für den Anbieterzugang |
| `OB_PORTAL_IP` | Genau eine öffentliche Betreiber-IP, ohne CIDR-Präfix |
| `OB_PROXY_IP` | Direkter Netzwerkpartner des Dienstes, wie im Container sichtbar. Dieser Proxy muss die Kopfzeile `X-OpenBilanz-IP` bei jedem Aufruf mit der tatsächlichen Quelladresse überschreiben. |
| `OB_VAULT_LOCAL_PORT` | Port für die Prüfung des lokalen Browser-Ursprungs, standardmäßig 13338 |
| `OB_VAULT_KEY_FILE` | Getrennt verwahrter zufälliger 32-Byte-Betriebsschlüssel. Bei lokaler Einrichtung standardmäßig `storage.key` im Laufzeitverzeichnis |
| `OB_SUPPORT_PUBLIC` | Öffentlicher Supportschlüssel aus `node dist/hosting/index.mjs support-keys` |
| `OB_VAULT_BACKUP` | Neuer Pfad für `node dist/hosting/index.mjs backup` |

Für HTTPS müssen alle drei Einstellungen bereits vor dem Initialisieren feststehen. Eine bestehende localhost-Datenbank getrennt lassen. Nur der Proxy darf den Dienst erreichen. Die Quelladresse wird gemäß der [Caddy-Dokumentation](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) vom unmittelbar vorgeschalteten Proxy gesetzt. Die lokale Testkonfiguration akzeptiert keine weitergereichten IP-Angaben. Ein vorhandener gehosteter Kundenbestand ohne Netzregeln bleibt bei Aktivierung gesperrt. Vorher mit einem getrennten Testbestand prüfen.

### Docker

Für die Rücksicherung eine isolierte Kopie des Datenverzeichnisses und den zugehörigen Schlüssel verwenden. Mit den passenden Werten für `OB_VAULT_DIR`, `OB_VAULT_KEY_FILE` und `OB_VAULT_DOMAIN` prüft `node dist/hosting/index.mjs verify` die Datenbank, die Versionsketten und den Anbieterzugang. Anschließend die Wiederherstellung im Client mit einem Testmandanten erproben. Die serverseitige Prüfung kann verschlüsselte Buchhaltungsinhalte nicht fachlich bewerten.

[Compose](docker/vault.yaml) baut nur den isolierten Tresordienst und den Webclient. Verzeichnisse `data`, `backups` und `keys` außerhalb des Git-Arbeitsbaums neben `docker` im Deployment anlegen. UID 1000 benötigt Schreibzugriff auf Daten und Sicherungen sowie Lesezugriff auf die separat erzeugte Datei `keys/storage.key`. Der reguläre Container bindet das Schlüsselverzeichnis nur lesend ein und hat keinen Zugriff auf das Backupverzeichnis. Der Dienst verwendet genau einen Prozess und eine lokale SQLite-Datenbank. Keine parallelen schreibenden Replikate starten.

```sh
docker compose -p openbilanz-vault -f docker/vault.yaml build
docker compose -p openbilanz-vault -f docker/vault.yaml run --rm --no-deps vault init
docker compose -p openbilanz-vault -f docker/vault.yaml up -d --wait
sh docker/vault-backup.sh
```

Das Skript prüft die Kopie durch erneutes Öffnen und Lesen der aktuellen verschlüsselten Stände. Die [systemd-Unit](docker/openbilanz-vault-backup.service) und der [Timer](docker/openbilanz-vault-backup.timer) sind für tägliche Sicherungen mit rund 30 Tagen Aufbewahrung vorgesehen. Teste eine Wiederherstellung in einer getrennten Installation mit passendem Betriebsschlüssel und der ursprünglichen Domain. Für den produktiven Einsatz zusätzlich gegen Verlust des gesamten Servers absichern und Betriebsschlüssel getrennt sichern. Frühere Datenbanken enthalten alte Anmeldedaten. Nach einer Wiederherstellung Zugänge und Einladungen erneut prüfen.

### Sicherheitsmodell und offene Prüfungen

- Passkeys werden für den exakten Host geprüft. Der Dienst verlangt Benutzerprüfung. Sitzungen sind an Subdomain, Zugang, Passkey und Clienttyp gebunden und laufen spätestens nach acht Stunden ab. Der Desktop-Kopplungscode ist einmalig. Zugangsdaten, PRF-Ergebnisse und private Entschlüsselungsschlüssel gehören nie in Protokolle.
- Der Client leitet mit HKDF-SHA-256 getrennte Schlüssel ab. AES-256-GCM bindet verschlüsselte Nutzdaten an Organisation, Arbeitsbereich, Schlüsselgeneration, Versionsnummer und Vorgänger. Die lokalen Prüfstände erkennen ältere oder widersprüchliche bekannte Stände. Ein neues Gerät kann eine vollständig zurückgesetzte Serverhistorie nicht alleine erkennen.
- Der Inhaber kann die persönlichen Schlüssel seiner Teamkonten ableiten. Alle Leseberechtigten können Kopien anfertigen. Der Server prüft Schreibrechte. Gegen einen aktiv manipulierten Dienst gibt es noch keine unabhängige Prüfung der gesamten Geräte- und Freigabehistorie. Eine bösartige Webversion könnte Schlüssel beim Entsperren auslesen. Auch ein kompromittiertes Endgerät bleibt ein Risiko.
- Die Betriebsverschlüsselung schützt gespeicherte Anmelde- und Vertragsdaten und ergänzt die kundenseitige Verschlüsselung. Der Dienst benötigt Subdomains, pseudonyme Kennungen, Größen und Versionsnummern. Zeitpunkte und Netzwerkmetadaten können anfallen. Der Server kann Vertragsdaten lesen. Lokale Exporte, generierte PDFs, heruntergeladene Dokumente und die herkömmliche App liegen außerhalb des Tresors.
- Der lesende Server, MCP, Freigabelinks, Mail- und Bankdienste erhalten keinen automatischen Zugriff auf Tresordaten. Bei Bedarf separat und mit ausdrücklicher Datenfreigabe auf einem eigenen vertrauenswürdigen Gerät betreiben.
- Vor öffentlichem Betrieb werden DNS und TLS für die Kundendomains, getrennte Produktionsschlüssel, unabhängige Kryptografie- und Sicherheitsprüfung, Last- und Ausfalltests, Datenschutzprüfung, Zahlungsabwicklung, Überwachung und ein geprüfter Wiederanlauf benötigt. Der [Proxy-Entwurf](docker/vault.Caddyfile) setzt ein passendes Wildcard-Zertifikat voraus. Testidentitäten und Passkeys sind an den Testhost gebunden.
- Die Desktop-Testpakete werden mit `pnpm run package:desktop` nach dem Bundle erzeugt. Die lokale macOS-Signatur dient dem Test. Vor einer Verteilung sind eigenständige Signier- und Updateprozesse mit geschützten Schlüsseln, macOS-Notarisierung und Tests auf allen Zielsystemen erforderlich.

[WebAuthn PRF beim W3C](https://www.w3.org/TR/webauthn-3/#prf-extension) · [OWASP zur Mandantentrennung](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html) · [Electron-Sicherheit](https://www.electronjs.org/docs/latest/tutorial/security)

## Umstieg auf 3.3

1. Alle Clients gemeinsam aktualisieren. Vor dem Umstieg Datenbank und Betriebsschlüssel getrennt sichern. Wiederherstellung in einer abgeschotteten Kopie mit einer Testorganisation prüfen. Der Server prüft SQLite und die Kette der bis zu 20 aufbewahrten verschlüsselten Stände. Das ersetzt keine Entschlüsselung durch den Kunden. Den SHA-256-Nachweis der Kopie getrennt aufbewahren.
2. Beim ersten Entsperren eines alten Kontos wird der bisherige Vergleichswert über einen sitzungsgebundenen Nachweis durch einen öffentlichen Ed25519-Schlüssel ersetzt. Diese einmalige Migration setzt einen vertrauenswürdigen Altbestand voraus. Neu eingerichtete Passkeys erfordern eine Signatur über Domain, Konto, Vorgang, Gerät und Prüfschlüssel. Nur Browser mit Ed25519-Unterstützung verwenden.
3. Neue Firmenstände tragen eine Ed25519-Signatur des schreibenden Kontos über Firma, Version, Schlüsselgeneration, Vorgänger, verschlüsselte Daten und Prüfsumme der Freigaben. Der Verlauf enthält bis zu 128 signierte Vorgänger. Bei nicht belegbaren Sprüngen oder Rücksicherung stoppt die betroffene Firma. Vor dem Öffnen einer getrennten Kopie Kennung, Version und Prüfwert mit einem unabhängig gesicherten Stand vergleichen. Bei Professional starten neue Kopien ohne Teamfreigaben. Ein neues Gerät ohne gespeicherten Vergleichswert kann einen vollständigen Rücksprung nicht erkennen.
4. Unter **Passkeys und Geräte** einzelne Sitzungen beenden oder überall abmelden. Desktop-Sitzungen übernehmen die Zeitgrenze der Browseranmeldung. Eine lokale Sperre beendet nur die eigene Sitzung und offene Kopplungscodes. Ein kurzzeitiger Verbindungsfehler wird einmal toleriert. Bei Entzug des Zugangs sperrt der nächste Verbindungscheck.
5. Die Compose-Protokolle rotieren lokal. Nur berechtigte Betreiber erhalten Zugriff. Für die Betriebsabnahme die Ereignisse geschützt weiterleiten, Aufbewahrung festlegen und Ausfälle alarmieren. Das pseudonyme Mandantenkürzel wechselt beim Neustart. Keine Anfragekörper oder Zugangsdaten protokollieren.

Für Teammitglieder signiert das Inhaberkonto eine Schreibfreigabe für Kundendomain, Firmenjahr, Schlüsselgeneration, Freigaben, Kontokennung und persönlichen Prüfschlüssel. Client und Server prüfen diese Freigabe und die Signatur des schreibenden Kontos. Der Inhaber kann die persönlichen Schlüssel ableiten. Daraus folgen weder eine persönliche Zuordnung zum Menschen noch eine unabhängige fachliche Zweitfreigabe. Vor dem Betrieb mit echten Kundendaten sind eine externe Sicherheitsabnahme, ein dokumentierter Wiederanlauf und eine Prüfung der tatsächlich eingesetzten Proxy- und Geräteumgebung erforderlich.


## Selbstregistrierung im Pilotbetrieb

Bei OpenBilanz ist der Zugang zum kostenlosen Pilotbetrieb direkt möglich. Die Registrierung legt eine neue, getrennte Organisation mit einem Monatspreis von 0 Euro an. Es erfolgt keine Identitätsprüfung und keine automatische Abbuchung.

1. Auf der [Website](https://openbilanz.de/) **Registrieren** wählen. Optional einen Namen oder Firmennamen mit maximal 100 Zeichen angeben. **Jetzt registrieren** zeigt die zufällige Kundenadresse und den 24 Stunden gültigen Einmalcode an. Beides getrennt sichern. Bei aktiviertem E-Mail-Versand kannst du dir die persönliche Anmeldeseite zusenden lassen. Der Einmalcode bleibt im Browser.
2. Die Kundenadresse über denselben Internetanschluss öffnen, den Code eingeben, den Wiederherstellungsschlüssel sichern und den Passkey einrichten. Die bei der Registrierung verwendete IP wird als erste Zugangsregel gespeichert. Die Einrichtung der neuen Adresse kann einige Minuten dauern.
3. Im Anbieterportal **Kunden aktualisieren** wählen. Sieben Tage lang erscheint der freiwillig angegebene Name bei der Kundenadresse. Er dient zur Suche und ist kein Identitätsnachweis. Die Registrierungsdaten werden verschlüsselt gespeichert und nach sieben Tagen entfernt. Sicherungen können alte Stände enthalten. Der Zugang und die eingestellten Netzwerkregeln bleiben bestehen.
4. Wer bereits einen Abholcode hat, kann unter **Du hast schon einen Abholcode?** den Zugang am ursprünglichen Anschluss direkt abholen. Die ursprüngliche Frist von sieben Tagen gilt weiter. Der Code funktioniert einmal. Die Namen früherer Anfragen werden bei Abholung entfernt.

### Konfiguration auf einem eigenen Server

Die Registrierung ist standardmäßig deaktiviert. Richte eine eigene HTTPS-Route für `anmelden.<Kundenzone>` ein. Der Proxy muss dieselbe geprüfte Quell-IP wie bei den Kundenadressen übermitteln. Der Registrierungshost liefert keine Tresor-API. Die Portal-IP bleibt unverändert.

- `OB_SIGNUP=direct` aktiviert den Sofortzugang. Bestehende gültige Abholcodes sind dadurch auch bei bisher ausstehender Freigabe einlösbar. Pro sieben Tage sind höchstens drei Registrierungen je IPv4-Adresse oder IPv6-/64-Netz und insgesamt 200 möglich. Das Netzlimit erweitert die individuelle Zugangsregel nicht.
- `OB_SIGNUP=1` behält die manuelle Freischaltung bei. Im Anbieterportal unter **Registrierungen** die Anfrage prüfen und freischalten oder ablehnen. Abholung über den privaten Abholcode innerhalb von sieben Tagen. Die Registrierung ist bis zur Abholung widerrufbar.

## Einrichtung und Vertrag

Bei manueller Anlage über **Kunde manuell anlegen → Kunde anlegen** erscheinen die Zugangsdaten und bei konfiguriertem Adresspool **Einrichtung · DNS und Zugang**. Derselbe Bereich steht über die gewählte Kundenzeile erneut bereit. Die Kunden registrieren ihren eigenen Passkey mit der Einladung und sichern den Wiederherstellungsschlüssel. Für die Kundenzone unterstützt das Portal einen festen IPv4-Wert und ein IPv6-Präfix aus fünf Gruppen einschließlich abschließendem Doppelpunkt. Die letzten zwölf Hex-Zeichen des Kundennamens bilden die letzten drei IPv6-Gruppen. Den A-Eintrag beim Anlegen des individuellen AAAA-Eintrags ebenfalls setzen. Ein exakter Name verdrängt die Wildcard für diesen Namen ([RFC 4592](https://www.rfc-editor.org/rfc/rfc4592.html)). Die Kundenadresse ersetzt keine Netzwerkfreigabe. Die DNS-Prüfung prüft die aufgelösten Ziele. Ob IPv4 durch einen Platzhalter oder einen Einzelrecord entsteht, lässt sich daraus nicht ablesen.

Unter **Hosting und Tarif** können Inhaber die Gesamtzahl der Benutzer angeben, einen Wechsel anfragen und die Anfrage zurückziehen. Der kostenlose Pilot läuft weiter, bis ein Vertrag vereinbart wird. Für neue Anfragen gelten folgende monatliche Nettorichtwerte.

| Tarif | Grundpreis | Firmen inklusive | Benutzer inklusive | Je weiterer Benutzer |
| --- | ---: | ---: | ---: | ---: |
| Solo | 9,99 € | 1 | 1 | 2,99 € für den zweiten Platz |
| Business | 19,99 € | 2 | 3 | 3,99 € |
| Professional | 29,99 € | 3 | 3 | 4,99 € |

**Solo** ist auf zwei Personen einschließlich Inhaber begrenzt. Allein zahlst du 9,99 € netto im Monat. Mit einer zweiten Person, etwa für die Verwaltung, sind es insgesamt 12,98 €. Mehrere Passkeys und Geräte derselben Person zählen als ein Zugang.

1. Wähle unter **Hosting und Tarif** Solo mit zwei Benutzern. Sobald der Anbieter den Vertrag entsprechend gespeichert hat, kannst du unter **Meine Firmen → Team** eine zweite Person einladen.
2. Bestätige die Einladung mit vollem Arbeitszugriff. Beide Personen können auch selbst freigeben. Nur das erste Konto verwaltet die Teamzugänge.
3. Ein eingeladenes Konto reserviert den zweiten Platz auch nach Ablauf des Einmalcodes. Du kannst den Zugang erneuern. Sperren oder Entfernen gibt den Platz frei. Ein Tarifwechsel sperrt niemanden automatisch. Sind zu viele Plätze belegt, muss der Inhaber die Belegung vor dem Wechsel anpassen.

Ab der dritten Person passt **Business**. Drei Personen arbeiten für bis zu zwei Firmen zum Grundpreis von 19,99 €. Ein vierter Benutzer erhöht den Preis auf 23,98 €.

Bei **Professional** kostet jede weitere Firma ab der vierten 9,99 € netto im Monat. Jeder Benutzer zählt einmal pro Konto, unabhängig davon, für wie viele Firmen er arbeitet. Ein zusätzliches Geschäftsjahr, ein Passkey oder eine Sicherungskopie zählt nicht als Firma. Der Tarifrechner verwendet ausschließlich die eingegebenen Gesamtzahlen. Die Zugriffsrechte vergibst du weiterhin separat.

| Professional | Benutzer insgesamt | Rechnung pro Monat | Netto |
| --- | ---: | --- | ---: |
| 3 Firmen | 3 | Grundpreis | 29,99 € |
| 4 Firmen | 3 | 29,99 € + 9,99 € | 39,98 € |
| 4 Firmen | 5 | 29,99 € + 2 × 4,99 € + 9,99 € | 49,96 € |
| 5 Firmen | 5 | 29,99 € + 2 × 4,99 € + 2 × 9,99 € | 59,95 € |

Der Anbieter sieht Tarif, gewünschte Benutzerzahl und bei Professional die Firmenzahl. Die Tarifanfrage enthält keine Firmennamen und keine Liste der Zugriffsrechte. **Tarif berechnen → Tarif übernehmen** füllt die Konditionen aus. Erst **Vertrag speichern** ändert den Monatspreis. Änderungen an Zahlungsstand und Zugangsstatus lassen bestehende Vereinbarungen unverändert. Eine manuelle Preiseingabe gilt als individuelle Vereinbarung. Bei Solo prüft der Server die gebuchte Benutzerzahl bei Einladungen und beim Wechsel des Tarifs. Im kostenlosen Pilot ohne Tarif, bei Business und Professional bleibt die Teamgröße durch die technischen Grenzen beschränkt. Weitere Passkeys, Team-Einladungen oder Firmen ändern den Preis nicht automatisch.

Der Befehl `monthly` erzeugt pro aktivem, registriertem Kunden mit offenem Zeitraum und positivem Monatspreis höchstens einen Entwurf je UTC-Kalendermonat. Der Timer prüft täglich. **Monatsabrechnung → Abrechnung als CSV** liefert die Entwürfe in Cent. Preise, Teilmonate, Änderungen und Zahlungen vor der Rechnung prüfen. Die Monatsentwürfe lösen keine Zahlung aus. Vor dem endgültigen Löschen eines Kunden seine Abrechnung sichern.


## Anmeldelink und Rechnungen per E-Mail

Der optionale Versand über SMTP2GO ist ohne Konfigurationsdatei ausgeschaltet. Die Anmeldung funktioniert unabhängig davon.

1. [Absenderdomain bei SMTP2GO bestätigen](https://support.smtp2go.com/hc/en-gb/articles/9150216032537-Verified-Senders-Sender-Domain-vs-Single-Sender-Emails) und einen eigenen SMTP-Benutzer für OpenBilanz anlegen.
2. Außerhalb des Repositorys im geschützten Schlüsselverzeichnis eine Datei `smtp2go.json` mit den Zeichenketten `from` (Absenderadresse), `user` und `password` einrichten. Nur der Dienstbenutzer darf sie lesen, auf hosting2 UID 1000 und Modus 0400. Das Verzeichnis im Portalcontainer schreibgeschützt als `/keys` einbinden. Der Dateipfad lässt sich über `OB_SMTP2GO_FILE` ändern.
3. Den Portaldienst neu starten. Die Verbindung zu `mail.smtp2go.com` verwendet Port 465 mit direktem TLS. Vor Freigabe den Versand an eine eigene Testadresse prüfen. Eine fehlerhafte Datei deaktiviert das Modul. Bei Zustellfehlern versucht der Dienst den Versand bis zu viermal.

Bei der Direktregistrierung ist die Adresse freiwillig. Bestehende Inhaber finden die Einstellung unter **Abrechnung → E-Mail und Benachrichtigungen** oder **Meine Firmen → E-Mail und Anmeldelink**. Die erste Nachricht enthält die Anmeldeseite und einen achtstelligen Bestätigungscode für die E-Mail-Adresse. Er gilt 20 Minuten bei höchstens fünf Versuchen. Unbestätigte Adressen werden nach rund einem Tag entfernt. Der Dienst kann die betrieblich verschlüsselte E-Mail-Adresse für den Versand lesen. SMTP2GO verarbeitet die Empfängeradresse, den Anmeldelink und den Nachrichtentext.

Nach Bestätigung und Einwilligung führt ein Link bei einer neu als bezahlt erkannten eigenen Stripe-Testrechnung zu `/#abrechnung` auf der Kundenadresse. Die Nachricht enthält keine PDF, Zahlungsbeträge, Passkey-Einmalcodes oder Tresorschlüssel. Unter **Abrechnung** lassen sich die Hinweise abbestellen und die Adresse löschen. Ältere Sicherungen können frühere Einstellungen enthalten.

## Stripe-Testbetrieb

Der Test verwendet [Stripe Checkout mit Managed Payments](https://docs.stripe.com/payments/managed-payments/set-up). Die Anwendung akzeptiert ausschließlich Testschlüssel. Ein Test ändert weder Vertrag, Zugriffsrechte, Monatsentwürfe noch den echten Zahlungsstand. Für einen späteren Echtbetrieb sind separate Freigaben und ein Abgleich mit den Hostingverträgen erforderlich.

### Test durchführen

1. Im Anbieterportal **Stripe · Testumgebung** öffnen und **Sieben Testpreise prüfen** wählen. Ist das Portal selbst freigeschaltet, erscheint darunter ein unabhängiger Tarifrechner. Freigegebene Kunden finden den Test im Browser unter **Meine Firmen → Hosting und Tarif**. Nur das Inhaberkonto kann testen.
2. Tarif und Personenzahl wählen. Bei Professional lässt sich die Firmenzahl anpassen. Eine offene Tarifanfrage liefert die Auswahl im Kundentresor. **Test-Checkout vorbereiten** öffnet keinen Vertrag.
3. **Testzahlung bei Stripe öffnen** führt in einem separaten Tab zur Sandbox. Prüfe den Testmodus. Verwende ausschließlich fiktive Angaben und [Stripe-Testkarten](https://docs.stripe.com/testing). Die Rückkehrseite bestätigt keine Zahlung.
4. Über **Teststatus aktualisieren** den Zustand mit Stripe abgleichen. Wer den Checkout noch nicht abgeschlossen hat, kann über **Test-Checkout beenden** den Link ungültig machen und neu beginnen. Ein angelegtes Testabo lässt sich im Stripe-Dashboard der Sandbox kündigen. Nach dem Ende kann der nächste Test beginnen.
5. Mit **Kunden aktualisieren** sieht der Anbieter den letzten Teststatus einer Kundenorganisation getrennt vom Zahlungsstand des echten Vertrags.

### Einrichtung

1. In einer eigenen Stripe-Sandbox Managed Payments für die angebotene Leistung und den [passenden Produktsteuercode](https://docs.stripe.com/payments/managed-payments/eligibility) prüfen. Die Preise sind monatliche EUR-Stückpreise mit exklusiver Steuer. Die Vorschau läuft lokal im Verzeichnis `v3`.

   ```sh
   pnpm exec tsx apps/hosting/stripe-sandbox.ts --catalog
   ```

2. Die sieben Testpreise manuell anlegen oder für die Einrichtung `OB_STRIPE_TEST_KEY` und `OB_STRIPE_TAX_CODE` über einen vertraulichen Kanal bereitstellen. Der folgende Aufruf legt fehlende Testprodukte samt Preisen an, prüft die Beträge und gibt die Preis-IDs als JSON aus. Er verwendet feste Produktkennungen und überschreibt keine vorhandenen Produkte.

   ```sh
   pnpm exec tsx apps/hosting/stripe-sandbox.ts --create-test-catalog
   ```

3. Im Testmodus einen [Webhook](https://docs.stripe.com/webhooks) für die Registrierungsdomain unter `https://anmelden.<Kundenzone>/_stripe/webhook` anlegen. Diese Route benötigt den normalen Reverse Proxy mit geprüfter Client-IP. Die IP-Freigabe des Anbieterportals bleibt unverändert. Ereignisse als vollständige Objekte mit Version `2025-03-31.basil` abonnieren.

   - `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`
   - `customer.subscription.updated`, `customer.subscription.deleted`
   - `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`

4. Die Konfiguration außerhalb des Repositories als `/keys/stripe-test.json` in den Portalcontainer einbinden. Alternativ den Pfad mit `OB_STRIPE_TEST_FILE` festlegen. Nur der Dienstbenutzer benötigt Leserechte. Platzhalter im Beispiel vollständig ersetzen. Für den laufenden Dienst einen eingeschränkten Testschlüssel mit Zugriff auf Preise, Checkout-Sitzungen, Abos und Rechnungen bevorzugen. Niemals Schlüssel, Webhook-Geheimnisse oder Checkout-Links in Tickets oder Protokolle kopieren.

   ```json
   {
     "key": "<Stripe-Testschlüssel>",
     "webhook": "<Signaturgeheimnis des Test-Webhooks>",
     "tenants": ["portal.example.org", "k-beispiel.kunden.example.org"],
     "prices": {
       "Solo": "<Preis-ID>", "SoloUser": "<Preis-ID>",
       "Business": "<Preis-ID>", "BusinessUser": "<Preis-ID>",
       "Professional": "<Preis-ID>", "ProfessionalUser": "<Preis-ID>",
       "ProfessionalCompany": "<Preis-ID>"
     }
   }
   ```

5. Nur ausdrücklich freigegebene Hosts unter `tenants` eintragen. Wildcards sind unzulässig. Vor dem Neustart Datei und Rechte prüfen. Ungültige Konfigurationen verhindern den Start. Ohne Datei bleibt die Anbindung aus. Vor der Abschaltung laufende Testabos und Webhook im Stripe-Dashboard deaktivieren.

### Rechnungen im Inhaberkonto

Im Browser zeigt **Abrechnung** den Hostingvertrag und getrennt davon bis zu 100 Rechnungen des aktuellen Testabos. Die PDF öffnet sich bei Stripe. Wer noch keine Firma angelegt hat, findet die Belege unter **Meine Firmen → Hosting und Tarif**.

Eine einzelne bereits bezahlte Testrechnung aus dem Portal lässt sich nach Freigabe durch den Rechnungsempfänger in der geschützten Konfiguration unter `sharedInvoices` zuordnen. Jeder Eintrag enthält `domain` (freigeschaltete Kundenadresse), `invoice` (Rechnungs-ID) und `subscription` (zugehörige Abo-ID). Vorher Rechnungsdaten, Abo und Empfänger prüfen. Die Freigabe überträgt keinen Vertrag. Zum Widerruf Eintrag entfernen und Dienst neu starten. Bereits geöffnete Stripe-Links und heruntergeladene PDFs bleiben außerhalb von OpenBilanz.

### Zahlungsnachweis und Grenzen

Die App überträgt für den Checkout Preis-IDs, Mengen, eine zufällige Referenz und die gemeinsame Rücksprungadresse. Schlüssel und Tresorinhalte bleiben außen vor. Die Checkout-URL wird nur dem angemeldeten Inhaberkonto zum Öffnen zurückgegeben. Stripe erhält die auf der Zahlungsseite eingegebenen Angaben direkt.

OpenBilanz prüft die Signatur über den unveränderten Webhook-Inhalt mit fünf Minuten Zeittoleranz. Bekannte Ereignisse stoßen einen erneuten Abruf der aktuellen Sitzung samt Abo und letzter Rechnung an. Pro Versuch speichert der Dienst die letzten 64 Ereigniskennungen. Veraltete Ereignisse überschreiben den Zustand daher nicht mit alten Zahlungsdaten. Bei Ausfall des Webhooks ist der Status manuell abrufbar.

Bei einem Verbindungsabbruch verwendet der Dienst dieselbe Referenz für einen erneuten Start. Bleibt ein Versuch länger als 23 Stunden ohne bestätigte Sitzungskennung, prüfe die Sandbox vor einem weiteren Versuch. Automatische Wiederholungen sind dann gesperrt. Der Test umfasst volle monatliche Tarifbeträge. Rabatte, Gutschriften, Erstattungen und anteilige Tarifwechsel benötigen vor dem Echtbetrieb eine eigene Prüfung.
