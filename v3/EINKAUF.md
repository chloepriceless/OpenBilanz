# Lieferanten vergleichen und Material kalkulieren

[App öffnen](https://openbilanz.de/app/) · [Handbuch](HANDBUCH.md#warenkorb-importieren) · [Beispieldateien](examples/carts/)

**Für ein Angebot oder eine Rechnung** öffnest du im Entwurf **Warenkorb oder Rechnung importieren → Lieferanten vergleichen**. Für den Artikelstamm wählst du **Rechnungen → Artikel → Artikel importieren**. Unter **Betrieb → Einkauf** kannst du Preise vergleichen und einen IDS-Warenkorb herunterladen. Starte direkt im Entwurf, wenn du die Auswahl dort weiterverwenden möchtest.

## In zwei Minuten ausprobieren

1. Lade [DATANORM.001](examples/carts/DATANORM.001) und [ids-demo.xml](examples/carts/ids-demo.xml) als Originaldateien herunter. Beide enthalten erfundene Artikel. Öffne sie unter **Kataloge und Angebote**.
2. Wähle die IDS-Datei unter **Geöffnete Datei**. Klicke beim Kupferrohr auf **Vergleichen**. Die Artikelnummern sind verschieden. Dieselbe GTIN und Einheit verbinden die beiden Angebote.
3. Vergleiche **10 m**. Der Katalog ergibt 24,00 € netto, der Shop 21,50 €. Trage beim Shop 5,00 € Fracht ein. Jetzt ist der Katalog um 2,50 € günstiger.
4. Klicke auf **Angebot wählen**. Im Entwurf kopiert **Zur Kalkulation** die Auswahl. Prüfe Einkaufspreise, Marge oder Aufschlag, Umsatzsteuer und Menge, bevor du die Positionen übernimmst. Änderungen in der Lieferantenauswahl erfordern eine erneute Übergabe.

Die Fracht zählt im Vergleich einmal für die gesamte Vergleichsmenge einer Alternative. Sie wird separat kalkuliert. Für einen Warenkorb mit mehreren Artikeln die Lieferkosten je Bestellung prüfen. Gleiche Artikelnummern verschiedener Händler sind kein zuverlässiger Vergleich. Über **Vergleichen** kannst du weitere gleichwertige Artikel mit derselben Einheit manuell ergänzen. Achte auf Verpackungsgrößen, Mindestmengen, Preisstaffeln, Gültigkeit und Lieferfähigkeit.

## Katalog und Preisänderungen

- **DATANORM 4** liest vollständige A-Sätze, die GTIN aus B-Sätzen und Preise je 1, 10, 100 oder 1.000 Einheiten. Bei falschen Umlauten vor dem Öffnen DOS 850 oder Windows 1252 wählen. Unbekannte Einheiten werden mit Hinweis ausgelassen.
- Bei Listenpreisen bleibt der Einkaufspreis offen. Nur wenn der Rabatt für alle betroffenen Artikel gilt, trage ihn beim Lieferanten ein. 0 % bestätigt den Listenpreis. Prüfe die Rabattgruppen. Nettopreise erhalten keinen zweiten Rabatt.
- **DATPREIS** aktualisiert eine Kopie. Wähle zuerst den passenden Katalog als Bezugsdatei und öffne dann [DATPREIS.001](examples/carts/DATPREIS.001). Das Beispiel senkt den Rohrpreis von 2,40 € auf 2,30 € je Meter. Unterstützt sind direkte Preise und ein einfacher prozentualer Abschlag. Mehrstufige Konditionen, separate Rabattdateien und DATANORM 5 sind offen.
- **CSV** braucht für den Vergleich einen eindeutig benannten Netto-Einzelpreis. Für weitere Shopformate, Tabellen und PDFs siehe [Warenkorb importieren](HANDBUCH.md#warenkorb-importieren).

## GAEB-Leistungsverzeichnis

Öffne [rohr.x83](examples/carts/rohr.x83), wähle es als **Bezugsdatei** und öffne die [Antwort rohr.x84](examples/carts/rohr.x84). OpenBilanz ordnet die Einheitspreise anhand der Ordnungszahl zu und prüft Menge, vorhandene Einheit und gegebenenfalls den Namen des Leistungsverzeichnisses. Die Beispielposition 01.0010 hat 10 m zu je 2,20 €. Bestätige **Einheitspreise als Netto-Einkaufspreise übernehmen** nur bei einem entsprechenden Lieferantenangebot. Prüfe Sonderpositionen einzeln.

Der Import unterstützt Positionen in GAEB DA XML X81, X82, X83, X84 und X86. Kurztexte, Zuschläge und Bedingungen am Original abgleichen. Für die Kalkulation sind maximal 400 Zeichen je Beschreibung möglich. Kein vollständiger GAEB-Rundlauf, kein Export einer Angebotsabgabe und keine älteren D- oder P-Dateien.

## IDS Connect 2.5

Eine vorhandene IDS-Warenkorbdatei kannst du direkt öffnen. Der Nettopreis im IDS-Feld `NetPrice` gilt für die gesamte Positionsmenge. Fehlende Preise bleiben offen. **IDS-Warenkorb laden** erstellt eine XML-Datei für einen Lieferanten mit Artikelnummern, Mengen und Einheiten. Verwende dessen eigene Artikelnummern mit höchstens 15 Zeichen und Mengen mit bis zu zwei Nachkommastellen.

### Optional direkt zum Shop

Du brauchst die vom Händler bestätigte IDS-HTTPS-Adresse. Ein normaler Link zur Shop-Startseite reicht nicht. Der lokale Helfer läuft auf deinem Rechner. Er setzt eine [Entwicklungsumgebung](BETRIEB.md) im Verzeichnis `v3` voraus.

```sh
pnpm install --frozen-lockfile
pnpm ids https://shop.example.org/ids
```

Ersetze die Beispieladresse. Nach `pnpm run bundle` geht auch `node dist/intake/ids.mjs https://shop.example.org/ids`.

1. Öffne den ausgegebenen Link auf demselben Gerät. Prüfe die Zieladresse. Zugangsdaten gehören ausschließlich in das Formular. Dein Browser sendet sie direkt an den gewählten Shop.
2. Öffne den Shop für den Warenkorbempfang (WKE). Für die Übergabe (WKS) wähle vorher die exportierte XML-Datei. Der Browser überträgt dabei die gesamte gewählte Datei. Prüfe Preise und Mengen im Shop. OpenBilanz löst keine Bestellung aus.
3. Gib den Warenkorb im Shop an die Handwerkersoftware zurück. Öffne die heruntergeladene Datei in OpenBilanz. Der lokale Dienst wartet bis zu 30 Minuten auf eine Rückgabe vom gewählten Shop.

Shop und Browser müssen die Rückgabe per Formular an `http://127.0.0.1` auf einem dynamischen Port mit passender Herkunft unterstützen. Umleitungen auf andere Hosts, geschützte lokale Netzwerke oder Vorgaben des Shops können dies verhindern. Nutze dann den Dateiexport. Die Übertragung wurde mit einem simulierten Shop getestet. Eine Freigabe für einzelne Händler steht aus.

## Grenzen und Quellen

Die geöffneten Kataloge bleiben im Arbeitsspeicher der Ansicht. **Alle Dateien schließen** leert die Auswahl. Bereits in die Kalkulation kopierte Daten bleiben dort erhalten. Bis zu zwölf Dateien, 25 MB je Upload, 150.000 Artikel insgesamt, maximal 100 Positionen je Übernahme. Für GAEB und IDS gelten zusätzlich 8 Millionen Zeichen und 25.000 Positionen je Datei. Nur Preise in EUR verwenden.

[GAEB DA XML und Schemata](https://www.gaeb.de/de/service/downloads/gaeb-datenaustausch/) · [IDS Connect 2.5](https://itek-branchenwissen.atlassian.net/wiki/spaces/DKB/pages/182944462/IDS-Connect+Version+2.5) · [IDS-Schemata](https://itek-branchenwissen.atlassian.net/wiki/spaces/DKB/pages/584253523) · [DATANORM-4-Felder](https://storage.mamasys.info/mamasys-images/MAMASYS_CONTENT/doku_datanorm_v4.pdf) · [Beispiele zur Preispflege](https://flace.de/datanorm-preisaenderung-preispflege/)
