# Externe Buchungs-API (Self-Hosting)

Die API ist eine allgemeine HTTP-/JSON-Schnittstelle von OpenBilanz. Sie kann von beliebigen autorisierten externen Anwendungen unabhängig von deren Programmiersprache, Hersteller oder Architektur verwendet werden. Das Java-Beispiel ist lediglich ein möglicher Client; OpenBilanz benötigt weder Java noch ein bestimmtes aufrufendes Programm.

Aktivierung: `api.enabled = true` und zufälliges Geheimnis `api.token` oder `OPENBILANZ_API_TOKEN`. Neustart. Die API arbeitet auf dem bereits angelegten Jahresabschluss des gewählten Mandanten. `jahr` bezeichnet das Kalenderjahr des Abschlussstichtags. Standardmandant: `standard`. Sind mehrere Jahresabschlüsse für dasselbe Jahr vorhanden, liefert die API einen Konflikt statt willkürlich zu wählen. Kein automatisches Anlegen von Geschäftsjahren oder Konten.

Die neuen Endpunkte verlangen `Authorization: Bearer <Token>`. Der übrige Originalserver besitzt weiterhin keine Authentifizierung: nur über Loopback betreiben. Diese Ergänzung ist kein allgemeines Sicherheitskonzept für Netzwerkbetrieb.

## Upsert

`POST /api/buchungen/upsert?mandant=standard&jahr=2025`

Content-Type: `application/json`, UTF-8. Beispiel:

```json
{
  "datum": "2025-03-15",
  "soll": "6855",
  "haben": "1830",
  "text": "Kontoführungsgebühr",
  "betrag": 12.34,
  "belegnummer": "0017",
  "belegposition": "12"
}
```

Schlüssel ist das exakte Tupel `(datum, soll, haben, text)`. Buchungsbetrag positiv, maximal zwei Nachkommastellen; Soll und Haben müssen existieren und verschieden sein. ISO-Datum muss im Geschäftsjahr liegen. Kontonummern als Strings, exakt wie in OB. Belegfelder optional, ausschließlich Ziffern oder leer; als Strings bleiben führende Nullen erhalten. Weggelassene Belegfelder bleiben bei einem Update unverändert; `""` leert sie. Bei abgeschaltetem `features.receipt-number` sind beide Belegfelder deaktiviert; `features.receipt-position=false` deaktiviert nur die Position. Nichtleere deaktivierte Felder werden mit HTTP 400 zurückgewiesen, leere deaktivierte Felder ignoriert (auch beim Update; vorhandene Metadaten bleiben erhalten). Andere vom Client übergebene Felder (z.B. `id`, `fest`, `hash`) werden nicht übernommen. Die API erzeugt IDs, schreibt ein Änderungsprotokoll und setzt keine Festschreibung. Ein Update behält die vorhandene ID. Sind Schlüsselattribute verändert, handelt es sich nicht mehr um denselben Schlüssel; die API fügt dann eine weitere Buchung ein. Nicht für die nachträgliche Änderung einer festgeschriebenen Buchung verwenden. Bei festgeschriebenem Treffer, Storno-Bezug, mehrdeutigem Schlüssel oder festgestelltem Abschluss erfolgt keine Änderung.

Erfolg: HTTP 201 für Insert, HTTP 200 für Update; JSON `{ "aktion": "inserted" | "updated", "buchung": {...}, "warnungen": [...] }`. Weiche Plausibilitätswarnungen aus dem Buchungsprüfer werden zurückgegeben; der Aufrufer muss sie prüfen. Fehler: 400 Eingabe ungültig; 401 Token fehlt/falsch; 404 API deaktiviert, Mandant oder Abschluss fehlt; 409 Festschreibung, Mehrdeutigkeit oder Konflikt; 405 falsche HTTP-Methode; 500 interner Fehler. Fehlerantwort: `{ "fehler": "..." }`.

## Abfrage

`GET /api/buchungen?mandant=standard&jahr=2025`

Antwort HTTP 200:

```json
{
  "mandant": "standard",
  "jahr": 2025,
  "abschlussId": "A-...",
  "buchungen": [
    { "id": "B-...", "datum": "2025-03-15", "soll": "6855", "haben": "1830", "text": "Kontoführungsgebühr", "betrag": 12.34, "belegnummer": "0017", "belegposition": "12" }
  ]
}
```

Alle Buchungen einschließlich offener, festgeschriebener und Storno-Buchungen werden in gespeicherter Reihenfolge geliefert. `fest` fehlt bei manchen offenen Altsätzen und ist daher bei der Auswertung als false zu behandeln. Keine Pagination. Deaktivierte Belegfelder entfallen in GET und Upsert-Erfolgsantworten vollständig. Die internen Daten und Sicherungen bleiben unverändert; für eine vollständige Prüfung der Belegzuordnung müssen beide tatsächlich benötigten Features aktiv sein. Die Konfiguration kann über `GET /api/config` (öffentliche Feature-Einstellungen) abgefragt werden. Die externe Projektion bei abgeschalteten Belegfeldern ist kein vollständiger Prüfkettendatensatz.

## Java 23 (Standardbibliothek)

```java
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

public class OpenBilanzClient {
    private static final String BASE = "http://127.0.0.1:3000/api/buchungen";
    private static final String TOKEN = System.getenv("OPENBILANZ_API_TOKEN");
    private static final HttpClient CLIENT = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(5)).build();

    public static void main(String[] args) throws Exception {
        if (TOKEN == null || TOKEN.isBlank()) throw new IllegalStateException("API-Token fehlt");
        String query = "?mandant=standard&jahr=2025";
        String body = """
            {"datum":"2025-03-15","soll":"6855","haben":"1830",
             "text":"Kontoführungsgebühr","betrag":12.34,
             "belegnummer":"0017","belegposition":"12"}
            """;
        HttpRequest upsert = HttpRequest.newBuilder(URI.create(BASE + "/upsert" + query))
            .timeout(Duration.ofSeconds(15))
            .header("Authorization", "Bearer " + TOKEN)
            .header("Content-Type", "application/json; charset=utf-8")
            .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8)).build();
        var r = CLIENT.send(upsert, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (r.statusCode() != 200 && r.statusCode() != 201)
            throw new IllegalStateException(r.statusCode() + ": " + r.body());
        System.out.println(r.body());
        HttpRequest get = HttpRequest.newBuilder(URI.create(BASE + query))
            .timeout(Duration.ofSeconds(15)).header("Authorization", "Bearer " + TOKEN).GET().build();
        var result = CLIENT.send(get, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (result.statusCode() != 200) throw new IllegalStateException(result.statusCode() + ": " + result.body());
        System.out.println(result.body());
    }
}
```

Für variable Buchungsdaten einen JSON-Serializer (z.B. Jackson) verwenden, nicht Strings per Hand konkatenieren. Beträge in Java vorzugsweise `BigDecimal` mit zwei Nachkommastellen. Bei mehreren laufenden Anwendungen kann ein älterer Browser-Stand nicht den neueren API-Stand überschreiben: serverseitiges PUT eines veralteten Abschlusses wird mit 409 zurückgewiesen. Die Oberfläche fordert das Neuladen an; deshalb nach externen Änderungen vor manueller Bearbeitung den Abschluss neu laden. Keine parallelen Schreibzugriffe durch mehrere Node-Server auf dasselbe Datenverzeichnis.
