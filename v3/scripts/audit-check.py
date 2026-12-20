#!/usr/bin/env python3
"""Read an OpenBilanz audit ZIP without extracting or changing the originals."""

import argparse
import csv
import hashlib
import io
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from collections import defaultdict
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path


def check(ok, message):
    if not ok:
        raise ValueError(message)


def amount(value):
    return Decimal(value.replace(",", "."))


def unescape(value):
    # The export prefixes formula starts and existing apostrophes exactly once.
    if value.startswith("'"):
        value = value[1:]
    return re.sub(r"\\([\\nr0])", lambda m: {"n": "\n", "r": "\r", "0": "\0", "\\": "\\"}[m[1]], value)


def read_tables(archive, manifest):
    index = archive.read("index.xml")
    check(b"<!ENTITY" not in index and b"\x00" not in index, "Unerwartete XML-Definition")
    xml = ET.fromstring(index.decode("utf-8"))
    data = {}
    primary = {}
    references = []
    # CPython versions using C long here cannot accept sys.maxsize on 64-bit Windows.
    csv.field_size_limit(2**31 - 1)
    for table in xml.findall("./Media/Table"):
        name = table.findtext("Name")
        path = table.findtext("URL")
        check(name not in data and path == name + ".csv", "Tabellenname oder Dateizuordnung")
        layout = table.find("VariableLength")
        columns = [c for c in layout if c.tag in ("VariablePrimaryKey", "VariableColumn")]
        header = [c.findtext("Name") for c in columns]
        check(len(header) == len(set(header)), "Spaltennamen in " + name)
        delim = layout.findtext("ColumnDelimiter")
        sep = layout.findtext("RecordDelimiter")
        quote = layout.findtext("TextEncapsulator")
        body = archive.read(path)
        offset = int(table.findtext("SkipNumBytes"))
        check(body[:offset] == (delim.join(header) + sep).encode(), "Spaltenversatz in " + name)
        check(table.find("UTF8") is not None and table.findtext("DecimalSymbol") == ",", "Zeichensatz oder Dezimalzeichen")
        check(sep == "\r\n" and body.endswith(b"\r\n"), "Zeilenende in " + name)
        reader = csv.reader(io.StringIO(body[offset:].decode("utf-8"), newline=""),
                            delimiter=delim, quotechar=quote, strict=True)
        data[name] = []
        for number, row in enumerate(reader, 1):
            where = f"{name}, Datensatz {number}"
            check(len(row) == len(columns), "Spaltenzahl in " + where)
            for column, value in zip(columns, row):
                if not value:
                    continue
                if column.find("Date") is not None:
                    check(date.fromisoformat(value).isoformat() == value, "Datum in " + where)
                digits = column.findtext("Numeric/Accuracy")
                if digits is not None:
                    check(re.fullmatch(r"-?\d+(,\d+)?", value) and
                          len(value.partition(",")[2]) <= int(digits), "Zahl in " + where)
            data[name].append(dict(zip(header, map(unescape, row))))
        key = layout.findtext("VariablePrimaryKey/Name")
        if key:
            keys = {r[key] for r in data[name]}
            check("" not in keys and len(keys) == len(data[name]), "Primärschlüssel in " + name)
            primary[name] = keys
        for link in layout.findall("ForeignKey"):
            references.append((name, link.findtext("Name"), link.findtext("References")))
    check({n: len(t) for n, t in data.items()} == manifest["counts"], "Zeilenzahl laut Manifest")
    check({n + ".csv" for n in data} == {n for n in archive.namelist() if n.endswith(".csv")},
          "CSV ohne Tabellenbeschreibung")
    for name, field, target in references:
        check(all(not r[field] or r[field] in primary[target] for r in data[name]),
              f"Verweis von {name}.{field} auf {target}")
    print(f"{len(data)} Tabellen, {sum(map(len, data.values()))} Datensätze, {len(references)} Tabellenbezüge geprüft")
    return data


def check_positions(data, invoices):
    groups = defaultdict(lambda: defaultdict(Decimal))
    seen = set()
    for row in data.get("Positionen", []):
        key = row["RechnungID"]
        pair = (key, row["Position"])
        check(key in invoices and pair not in seen and int(pair[1]) > 0, "Positionsschlüssel " + key)
        seen.add(pair)
        # Some historical annual files contain only descriptive lines.
        if not all(row[k] for k in ("Menge", "EinzelpreisNetto", "Netto", "Steuersatz")):
            check(invoices[key]["Herkunft"] == "Jahresakte", "Unvollständige Rechnungsposition " + key)
            groups[key][None] = None
            continue
        rate, net = amount(row["Steuersatz"]), amount(row["Netto"])
        quantity, price = amount(row["Menge"]), amount(row["EinzelpreisNetto"])
        total = price * quantity
        if row.get("Minuten"):
            minutes = int(row["Minuten"])
            check(minutes > 0 and quantity == (Decimal(minutes) / 60).quantize(Decimal("0.0001"), ROUND_HALF_UP),
                  "Arbeitsminuten " + key)
            total = price * minutes / 60
        check(net == total.quantize(Decimal("0.01"), ROUND_HALF_UP), "Positionsbetrag " + key)
        groups[key][rate] += net
    for key, rates in groups.items():
        if None in rates:
            print("Hinweis · Unvollständige Positionen der Jahresakte gesondert prüfen · " + key)
            continue
        gross = sum(value + (value * rate / 100).quantize(Decimal("0.01"), ROUND_HALF_UP)
                    for rate, value in rates.items())
        check(gross == amount(invoices[key]["Brutto"]), "Positionssumme mit Umsatzsteuer " + key)


def reconcile(data, manifest):
    journal = {row["BuchungID"]: row for row in data.get("Journal", [])}
    check(len(journal) == len(data.get("Journal", [])), "Doppelte Buchung")
    invoices = {r["RechnungID"]: r for r in data.get("Rechnungen", [])}
    check(len(invoices) == len(data.get("Rechnungen", [])), "Doppelte Rechnung")
    check_positions(data, invoices)
    paths = {r["BelegID"]: r["Datei"] for r in data.get("Belege", [])}
    bank = {r["BuchungID"]: r["UmsatzID"] for r in data.get("Bank", [])}
    check(len(bank) == len(data.get("Bank", [])), "Doppelte Bankzuordnung")
    totals = defaultdict(lambda: [Decimal(0), Decimal(0)])
    tax = defaultdict(Decimal)
    for key, row in journal.items():
        value = amount(row["Betrag"])
        check(value > 0 and row["Soll"] != row["Haben"], "Betrag oder Konten bei " + key)
        check(row["Datum"][:4] == str(manifest["year"]), "Geschäftsjahr bei " + key)
        check(row["Buchungsperiode"] == row["Datum"][:7] and row["Waehrung"] == "EUR",
              "Buchungsperiode oder Währung bei " + key)
        check(row["Datei"] == (paths[row["BelegID"]] if row["BelegID"] else ""), "Belegpfad bei " + key)
        check(row["UmsatzID"] == bank.get(key, ""), "Umsatzverweis bei " + key)
        if row["RechnungID"]:
            invoice = invoices[row["RechnungID"]]
            credit = row["Haben"] == "1200" and invoice["Herkunft"] != "Jahresakte"
            number = invoice["Stornonummer"] if credit else invoice["Nummer"]
            check(number and row["BelegnummerRechnung"] == number, "Rechnungsnummer bei " + key)
        totals[row["Soll"]][0] += value
        totals[row["Haben"]][1] += value
        if row.get("SteuerVon"):
            base = journal[row["SteuerVon"]]
            check(base["VorgangID"] == row["VorgangID"], "Steuerbezug bei " + key)
            tax[row["SteuerVon"]] += value
        if row["StornoVon"]:
            base = journal[row["StornoVon"]]
            check(row["Datum"] >= base["Datum"] and value == amount(base["Betrag"]) and
                  row["Soll"] == base["Haben"] and row["Haben"] == base["Soll"], "Stornobezug bei " + key)
    accounts = data.get("Konten", [])
    check(len(accounts) == len(totals), "Kontenzahl")
    for account in accounts:
        debit, credit = totals.pop(account["Konto"])
        check([debit, credit, debit - credit] == [amount(account[k]) for k in ("Soll", "Haben", "Saldo")],
              "Kontenabstimmung " + account["Konto"])
    check(not totals, "Fehlendes Konto")
    payments = defaultdict(Decimal)
    seen = set()
    for table in ("Bank", "Zahlungen"):
        for row in data.get(table, []):
            key = row["BuchungID"]
            gross = amount(journal[key]["Betrag"]) + tax[key]
            check(gross == amount(row["Betrag"]), "Bruttobetrag in " + table + " bei " + key)
            if table == "Zahlungen":
                check(key not in seen and row["RechnungID"] in invoices, "Doppelte oder unbekannte Zahlung")
                seen.add(key)
                payments[row["RechnungID"]] += gross
            else:
                check(row["Datum"] == journal[key]["Datum"], "Bankdatum bei " + key)
                side = {"Eingang": "Soll", "Ausgang": "Haben"}[row["Richtung"]]
                check(journal[key][side] == "1800", "Richtung des Bankumsatzes bei " + key)
    adjustments = defaultdict(Decimal)
    postings = defaultdict(Decimal)
    final = {(r["RechnungID"], r["BuchungID"]) for r in data.get("Zahlungen", [])}
    for row in data.get("Ausgleiche", []):
        key = row["RechnungID"]
        check((key, row["BuchungID"]) in final, "Fehlende Schlusszahlung " + key)
        if row["Netto"] or row["Steuer"]:
            check(amount(row["Netto"]) + amount(row["Steuer"]) == amount(row["Brutto"]),
                  "Steueraufteilung des Ausgleichs " + key)
        adjustments[key] += amount(row["Brutto"])
        payments[key] += amount(row["Brutto"])
    for row in data.get("Ausgleichsbuchungen", []):
        postings[row["RechnungID"]] += amount(journal[row["BuchungID"]]["Betrag"])
    for key, total in postings.items():
        check(adjustments[key] == total, "Ausgleichsbuchungen " + key)
    for row in data.get("Rechnungen", []):
        key = row["RechnungID"]
        if row["Herkunft"] != "Jahresakte":
            check(row["VorjahrBezahlt"] and row["Offen"], "Fehlender Rechnungssaldo " + key)
        if row["Stornonummer"]:
            check(not payments[key] and not amount(row["VorjahrBezahlt"] or "0"), "Zahlbetrag trotz Storno " + key)
        elif row["VorjahrBezahlt"] and row["Offen"]:
            check(amount(row["Brutto"]) == payments[key] + amount(row["VorjahrBezahlt"]) + amount(row["Offen"]),
                  "Offener Posten " + key)
    for row in data.get("Belege", []):
        check(row["SHA256"] == manifest["sha256"][row["Datei"]], "Belegprüfsumme")
    for row in data.get("Rechnungen", []):
        for field in ("Kopie", "OriginalXML", "StornoXML"):
            check(not row.get(field) or row[field] in manifest["sha256"], "Fehlende Rechnungsdatei")
    print(f"{len(journal)} Buchungen, {len(accounts)} Konten, {len(payments)} geprüfte Rechnungssalden")
    return journal


def verify_bank(data, month, digest):
    rows = []
    for row in data.get("Bank", []):
        if row["Datum"][:7] != month:
            continue
        check(row["Richtung"] in ("Eingang", "Ausgang"), "Ungültige Zahlungsrichtung")
        source = {
            "id": row["UmsatzID"], "date": row["Datum"], "text": row["Text"],
            "cents": int(amount(row["Betrag"]) * 100), "incoming": row["Richtung"] == "Eingang",
            "entry": row["BuchungID"],
        }
        if row["Quellreferenz"]:
            source["sourceId"] = row["Quellreferenz"]
        rows.append(source)
    raw = json.dumps(rows, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
    check(hashlib.sha256(raw).hexdigest() == digest, "Bankdaten weichen vom Monatsnachweis ab " + month)


def source_amount(value):
    """Amounts in older annual files can use German thousands separators."""
    if value is None or value == "":
        return None
    text = str(value).strip()
    if isinstance(value, str) and re.fullmatch(r"[+-]?\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?", text):
        text = text.replace(".", "")
    return amount(text)


def split_terms(entry):
    # Optional tags precede free text and the annual projection in a fixed order.
    i = 8
    split = None
    parent = None
    for tag in ("source", "split", "invoice", "bank", "settlement", "taxOf"):
        if i >= len(entry) or entry[i] != tag:
            continue
        if tag == "split":
            split = (entry[i + 1], entry[i + 2])
            i += 1
        if tag == "taxOf":
            parent = entry[i + 1]
        i += 2
    return split, parent


def verify_splits(journal, postings, monthly):
    terms = {}
    for key, posting in postings.items():
        if posting:
            split = posting.get("split")
            terms[key] = ((split["rate"], split["tax"]) if split else None, posting.get("taxOf"))
    for _, proof in monthly.values():
        for entry in proof["rows"]:
            key = entry[0]
            verified = split_terms(entry)
            check(terms.get(key, verified) == verified, "Steueraufteilung im Änderungsverlauf " + key)
            terms[key] = verified
    reversed_by = {row["StornoVon"]: key for key, row in journal.items() if row["StornoVon"]}
    # Pre-history splits may have only one side in the change log, e.g.
    # after adding an original to an older unsealed net booking. Complete
    # only missing evidence from the journal, never overwrite a known value.
    for key, row in journal.items():
        parent = row["SteuerVon"]
        if not parent or row["StornoVon"]:
            continue
        terms.setdefault(key, (None, parent))
        if parent not in terms:
            rate = int(journal[parent]["Steuersatz"])
            terms[parent] = ((rate, amount(row["Betrag"]) * 100), None)
    children = {}
    for key, (split, parent) in terms.items():
        if parent:
            check(parent in journal and parent not in children and not split, "Steuerzeile " + key)
            children[parent] = key
    for key, (split, _) in terms.items():
        if not split:
            continue
        check(key in children and split[0] in (7, 19), "Fehlender Steueranteil " + key)
        child = children[key]
        check(amount(journal[child]["Betrag"]) * 100 == split[1], "Steueranteil bei " + key)
        check((key in reversed_by) == (child in reversed_by), "Unvollständiges Steuerstorno " + key)
    for key, row in journal.items():
        original = row["StornoVon"] or key
        if original not in terms:
            continue
        split, parent = terms[original]
        expected = reversed_by[parent] if parent and row["StornoVon"] else parent
        check(row["SteuerVon"] == (expected or ""), "Bezugsbuchung des Steueranteils " + key)
        if parent:
            split = terms[parent][0]
            check(split, "Fehlende Nettoaufteilung " + key)
        if split:
            check(row["Steuersatz"] == str(split[0]), "Steuersatz der Teilbuchung " + key)


def verify_projection(proof, entry, row, i):
    key = row["BuchungID"]
    fields = proof["sourceFields"]
    check(len(set(fields)) == len(fields) == len(entry[i + 1]) and entry[i - 9] == "projection",
          "Quellfelder im Monatsnachweis " + key)
    source = dict(zip(fields, entry[i + 1]))
    check(row["Hinweis"] == (entry[i - 8] or ""), "Beleghinweis " + key)
    projected_id = entry[i - 7]
    original = entry[7] or (projected_id if projected_id != "V3-" + key else "")
    check(row["AltID"] == original or
          not entry[7] and row["AltID"] == projected_id == "V3-" + key, "Quellkennung " + key)
    pairs = {"belegnummer": "Belegnummer", "belegposition": "Belegposition",
             "rechnungseingang": "Rechnungseingang", "afaQuelle": "AfAQuelle",
             "belegreferenz": "Belegreferenz"}
    # Issued invoices can supply dates and VAT identifiers from a separate snapshot.
    if not row["RechnungID"]:
        pairs.update({"leistungsdatum": "Leistungsdatum", "rechnungsdatum": "Rechnungsdatum",
                      "ustIdNr": "UStIDNr"})
    for field, column in pairs.items():
        if field in source:
            expected = source[field]
            check(row[column] == ("" if expected is None else str(expected)), column + " bei " + key)
    if "belegdatum" in source:
        day = source["belegdatum"]
        check(row["Belegdatum"] == (row["Rechnungsdatum"] if day is None else str(day)),
              "Belegdatum bei " + key)
    check(source_amount(source.get("euNetto")) == (amount(row["EUNetto"]) if row["EUNetto"] else None),
          "EU-Bemessungsgrundlage bei " + key)
    rates = {"1406": "19", "3806": "19", "1401": "7", "3801": "7"}
    accounts = [n for n in (row["Soll"], row["Haben"]) if n in rates]
    account = accounts[0] if len(accounts) == 1 else ""
    check(row["Steuerkonto"] == account, "Steuerkonto bei " + key)
    tax = amount(row["Betrag"]) if account or row["SteuerVon"] else source_amount(source.get("steuerbetrag"))
    check(tax == (amount(row["Steuerbetrag"]) if row["Steuerbetrag"] else None), "Steuerbetrag bei " + key)
    if not row["RechnungID"] and not row["StornoVon"] and not row["SteuerVon"]:
        split, _ = split_terms(entry)
        rate = split[0] if split else source.get("steuersatz")
        check(row["Steuersatz"] == (rates.get(account, "") if rate is None else str(rate)),
              "Steuersatz bei " + key)


def verify_links(proof, entry, row, documents, invoices, hashes):
    # Format 3+ stores the projection followed by a fixed series of tagged fields.
    for i in range(8, len(entry) - 6):
        if entry[i] != "sourceFields" or entry[i+2] != "attachment" or entry[i+5] != "invoiceXml":
            continue
        _, _, _, embedded, linked, _, xml = entry[i:i + 7]
        verify_projection(proof, entry, row, i)
        if linked:
            check(row["BelegID"] == linked[0] and documents[linked[0]] == linked[1],
                  "Belegzuordnung weicht vom Nachweis ab")
        if embedded and row["BelegID"]:
            check(documents[row["BelegID"]] == embedded.lower(), "Original weicht von der Jahresakte ab")
        if xml and xml != hashlib.sha256(b"").hexdigest():
            invoice = invoices[row["RechnungID"]]
            path = invoice["StornoXML" if row["Haben"] == "1200" else "OriginalXML"]
            check(hashes[path] == xml, "Ausgangs-XML weicht vom Nachweis ab")
        return
    check("sourceFields" not in proof, "Fehlende Quellfelder im Monatsnachweis")


def check_vat(data, changes, events):
    """Reconcile the declaration snapshots with the independently exported event history."""
    headers = {r["MeldungID"]: r for r in data.get("Meldungen", [])}
    check(len(headers) == len(data.get("Meldungen", [])), "Doppelte Meldung")
    values = defaultdict(dict)
    for row in data.get("Voranmeldungen", []):
        key, field = row["MeldungID"], row["Kennzahl"]
        check(key in headers and all(headers[key][k] == row[k] for k in (
              "Zeitraum", "StandRevision", "ErfasstUTC", "Benutzer", "Meldedatum", "Berichtigung")),
              "Abweichender Meldungsbezug " + key)
        check(re.fullmatch(r"[0-9]{2}", field) and field not in values[key],
              "Ungültige oder doppelte Kennzahl " + key)
        values[key][field] = amount(row["Betrag"]) * 100
    for key, row in headers.items():
        check("83" in values[key], "Kz 83 fehlt " + key)
    seen = set()
    for (revision, area, key), recorded in changes.items():
        if area != "UStVA":
            continue
        check(recorded and key in headers and key not in seen, "Änderungsverlauf der UStVA " + key)
        seen.add(key)
        row = headers[key]
        check(recorded["id"] == key and recorded["period"] == row["Zeitraum"] and
              recorded["revision"] == int(row["StandRevision"]) == revision - 1 and
              recorded["at"] == row["ErfasstUTC"] and recorded["date"] == row["Meldedatum"] and
              recorded["by"] == row["Benutzer"] == events[revision]["Benutzer"] and
              row["Berichtigung"] == ("ja" if recorded.get("corrected") else "nein"),
              "Meldungsdaten der UStVA " + key)
        for column, prop in (("DrittlandNetto", "drittland"), ("ErfassteKz83", "reported83")):
            actual = amount(row[column]) * 100 if row.get(column) else None
            check(actual == recorded.get(prop), column + " weicht vom Änderungsverlauf ab " + key)
        check(values[key] == recorded["values"], "Kennzahlen weichen vom Änderungsverlauf ab " + key)
    if headers:
        print(f"Voranmeldungen mit Änderungsnachweis · {len(seen)} / {len(headers)}")
        for key in sorted(headers.keys() - seen):
            print("Hinweis · Kein Änderungsnachweis zur Voranmeldung " + key)


def audit(archive, references, require_references=False):
    paths = archive.namelist()
    check(len(paths) == len(set(paths)), "Doppelte Dateinamen")
    manifest = json.loads(archive.read("Manifest.json"))
    check(manifest["format"] == "OpenBilanz-Pruefung-1", "Unbekanntes Paketformat")
    hashes = manifest["sha256"]
    check(set(paths) == set(hashes) | {"Manifest.json"} and "Manifest.json" not in hashes, "Dateibestand")
    for path, digest in hashes.items():
        check(hashlib.sha256(archive.read(path)).hexdigest() == digest, "SHA-256-Abweichung in " + path)
    print(f"{len(hashes)} Dateien mit Manifest abgeglichen, Jahr {manifest['year']}, Revision {manifest['revision']}")
    data = read_tables(archive, manifest)
    journal = reconcile(data, manifest)
    documents = {r["BelegID"]: r["SHA256"] for r in data.get("Belege", [])}
    events = {int(r["Revision"]): r for r in data.get("Protokoll", [])}
    check(len(events) == len(data.get("Protokoll", [])) and
          all(0 < rev <= manifest["revision"] for rev in events), "Protokollrevision")
    changes = {}
    postings = {}
    for table in ("Aenderungen", "Buchungsverlauf", "Belegverlauf"):
        for row in data.get(table, []):
            rev = int(row["Revision"])
            event = events[rev]
            check(event["ZeitpunktUTC"] == row["ZeitpunktUTC"] and event["Benutzer"] == row["Benutzer"],
                  "Protokollbezug in " + table)
            if table == "Aenderungen":
                ref = (rev, row["Bereich"], row["ObjektID"])
                check(ref not in changes and (row["Vorher"] or row["Nachher"]), "Mehrdeutige Änderung")
                if row["Vorher"]:
                    check(isinstance(json.loads(row["Vorher"]), dict), "Ungültiger Vorzustand")
                after = json.loads(row["Nachher"] or "null")
                check(after is None or isinstance(after, dict), "Ungültiger Folgezustand")
                changes[ref] = after
                if row["Bereich"] == "Buchung":
                    key = row["ObjektID"]
                    if key in postings:
                        check(postings[key] == json.loads(row["Vorher"] or "null"),
                              "Unterbrechung im Buchungsverlauf " + key)
                    postings[key] = after
    check_vat(data, changes, events)
    for key, posting in postings.items():
        if posting is None:
            check(key not in journal, "Gelöschte Buchung noch im Journal " + key)
            continue
        r = journal[key]
        check([posting[k] for k in ("id", "date", "debit", "credit", "cents", "text")] ==
              [key, r["Datum"], r["Soll"], r["Haben"], amount(r["Betrag"]) * 100, r["Text"]],
              "Journal weicht vom Änderungsverlauf ab " + key)
    for row in journal.values():
        for field, label in (("Buchungsrevision", "Gebucht"), ("Erfassungsrevision", "Erfasst")):
            if field not in row:
                continue
            event = events[int(row[field])] if row[field] else {}
            check(event.get("ZeitpunktUTC", "") == row[label + "UTC"] and
                  event.get("Benutzer", "") == row[label + "Von"],
                  "Protokollbezug " + label + " bei " + row["BuchungID"])
    texts = defaultdict(list)
    textfiles = set()
    for item in data.get("Belegtexte", []):
        key = item["BelegID"]
        number = int(item["Fassung"])
        revision = int(item["Revision"])
        event = events[revision]
        path = item["Datei"]
        check(key in documents and path not in textfiles and path.startswith("Belegtexte/") and
              hashes[path] == item["SHA256"] and archive.read(path).decode("utf-8").strip(),
              "Bestätigter Volltext " + key)
        check(number == len(texts[key]) + 1 and (not texts[key] or revision > texts[key][-1]) and
              event["Referenz"] == key and event["ZeitpunktUTC"] == item["BestaetigtUTC"] and
              event["Benutzer"] == item["Benutzer"], "Versionsnachweis des Belegtexts " + key)
        after = changes[(revision, "Beleg", key)]
        check(after["hash"] == documents[key] and after["verified"] == item["SHA256"]
              and after["versions"] == number, "Abweichung im Belegtextverlauf " + key)
        texts[key].append(revision)
        textfiles.add(path)
    check(textfiles == {n for n in paths if n.startswith("Belegtexte/")}, "Textdatei ohne Nachweis")
    for item in data.get("Belege", []):
        check(len(texts[item["BelegID"]]) == int(item.get("Textfassungen", "0")), "Zahl bestätigter Belegtexte")
    invoices = {r["RechnungID"]: r for r in data.get("Rechnungen", [])}
    variants = {}
    for row in data.get("Rechnungsdateien", []):
        key = (row["Nummer"], row["Syntax"])
        check(key not in variants and key[1] in ("UBL", "CII") and
              invoices[row["RechnungID"]]["Nummer"] == key[0] and hashes[row["Datei"]] == row["SHA256"],
              "Abweichende XML-Ausgabe der Jahresakte")
        variants[key] = row["SHA256"]
    check(all((number, "UBL") in variants and (number, "CII") in variants for number, _ in variants),
          "Unvollständige XML-Ausgabe der Jahresakte")
    for r in data.get("Belegverlauf", []):
        check(documents[r["BelegID"]] == r["SHA256"] and journal[r["BuchungID"]]["BelegID"] == r["BelegID"],
              "Belegverlauf stimmt nicht mit Originalen und Journal überein")
    previous = ""
    monthly = {}
    for seal in data.get("Festschreibungen", []):
        path = seal["Datei"]
        proof = json.loads(archive.read(path))
        key = seal["Monat"]
        check(hashes[path] == seal["SHA256"] and previous == seal["Vorgaenger"] == proof["previous"] and
              key == f"{proof['year']}-{proof['month']:02d}" and proof["company"] == manifest["company"] and
              key not in monthly, "Nachweiskette " + key)
        check(proof["revision"] == int(seal["Revision"]) and proof["by"] == seal["Benutzer"] and
              proof["at"] == seal["ZeitpunktUTC"], "Metadaten der Festschreibung " + key)
        check(seal["Format"] in {"1", "2", "3", "4", "5"} and
              proof["format"] == "OpenBilanz-Journal-" + seal["Format"], "Nachweisformat " + key)
        check(key[:4] == str(manifest["year"]) and path == "Nachweise/" + key + ".json", "Nachweispfad")
        if proof["format"] == "OpenBilanz-Journal-5":
            verify_bank(data, key, proof["bankSHA256"])
            for number, _, ubl, cii in proof["annualIssued"]:
                check(variants.get((number, "UBL"), "") == ubl and variants.get((number, "CII"), "") == cii,
                      "XML-Ausgaben weichen vom Monatsnachweis ab " + key)
        monthly[key] = (hashes[path], proof)
        previous = hashes[path]
        entries = {i for i, row in journal.items() if row["Datum"].startswith(key)}
        check(len(entries) == len(proof["rows"]), "Zeilenzahl im Monatsnachweis " + key)
        for entry in proof["rows"]:
            entries.remove(entry[0])
            r = journal[entry[0]]
            check(r["FestgeschriebenUTC"] == proof["at"] and r["Gesperrt"] == "ja",
                  "Sperrstatus oder Festschreibungszeit " + entry[0])
            verify_links(proof, entry, r, documents, invoices, hashes)
            check([r["Datum"], r["Soll"], r["Haben"], amount(r["Betrag"]) * 100, r["Text"]]
                  == entry[1:6], "Buchung weicht vom Nachweis ab " + entry[0])
            if entry[6]:
                check(r["StornoVon"] == entry[6], "Abweichender Stornobezug")
            elif r["StornoVon"] and "projection" in entry[8:]:
                # Older imports identified pairs by source IDs only.
                pos = entry.index("projection", 8)
                check(entry[pos + 2] == r["AltID"] and entry[pos + 8] == journal[r["StornoVon"]]["AltID"]
                      and entry[pos + 8], "Abweichendes Storno in der Jahresakte")
            elif r["StornoVon"]:
                check(proof["format"] in ("OpenBilanz-Journal-1", "OpenBilanz-Journal-2"),
                      "Unerwartete Stornozuordnung")
    verify_splits(journal, postings, monthly)
    check(all(r["Festgeschrieben"] == ("ja" if r["Datum"][:7] in monthly else "nein")
              and (r["Datum"][:7] in monthly or not r["FestgeschriebenUTC"]) for r in journal.values()),
          "Festschreibungskennzeichen")
    check({n for n in paths if n.startswith("Nachweise/")} ==
          {r["Datei"] for r in data.get("Festschreibungen", [])}, "Nachweis fehlt im Verzeichnis")
    if "Monatsstatus" in data:
        statuses = {}
        counts = defaultdict(int)
        for row in journal.values():
            counts[row["Buchungsperiode"]] += 1
        for row in data["Monatsstatus"]:
            key = row["Monat"]
            check(key not in statuses and date.fromisoformat(key + "-01").year == manifest["year"],
                  "Monat im Periodenverzeichnis")
            check(int(row["Buchungen"]) == counts.get(key, 0) and
                  row["Festgeschrieben"] == ("ja" if key in monthly else "nein") and
                  row["VorlaeufigGesperrt"] in (("nein",) if key in monthly else ("ja", "nein")),
                  "Abweichender Monatsstatus " + key)
            statuses[key] = row["VorlaeufigGesperrt"]
        check(set(counts) <= statuses.keys() and monthly.keys() <= statuses.keys(), "Monatsstatus fehlt")
        for event in reversed(data.get("Protokoll", [])):
            action = event["Aktion"]
            key = action[-7:]
            if key not in statuses or key in monthly:
                continue
            if action in ("Monat gesperrt " + key, "Monat geöffnet " + key):
                check(statuses.pop(key) == ("ja" if "gesperrt" in action else "nein"),
                      "Abweichender Sperrvermerk " + key)
    compared = set()
    for path in references:
        raw = path.read_bytes()
        parsed = json.loads(raw)
        external = parsed.get("journal", parsed)
        month = f"{external['year']}-{external['month']:02d}"
        check(month in monthly, "Externer Monatsnachweis fehlt im Paket")
        check(month not in compared, "Doppelte externe Referenz für " + month)
        compared.add(month)
        digest, proof = monthly[month]
        # Compare parsed values, avoiding number formatting differences between JS and Python.
        check(external == proof and ("journal" not in parsed or parsed["hash"] == digest),
              "Externer Monatsnachweis stimmt nicht überein")
    print(f"Geprüfte Monatsnachweise und externe Referenzen · {len(monthly)} / {len(compared)}")
    if missing := sorted(set(monthly) - compared):
        print("Ohne externe Referenz · " + ", ".join(missing))
    if require_references:
        check(monthly and not missing, "Externe Monatsreferenzen fehlen oder keine Festschreibungen vorhanden")
    if not references:
        print("Kein externer Abgleich. Ein vollständig ersetzter Datenstand kann unentdeckt bleiben.")
    print("Technische Prüfung abgeschlossen. Inhaltliche Prüfung und Vollständigkeitsnachweis bleiben erforderlich.")


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        if not stream.isatty():
            stream.reconfigure(encoding="utf-8", errors="backslashreplace")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--reference", type=Path, action="append", default=[], help="Separat gesicherter Monatsnachweis")
    parser.add_argument("--require-references", action="store_true",
                        help="Mindestens einen Nachweis und externe Referenzen für alle Festschreibungen verlangen")
    args = parser.parse_args()
    try:
        with zipfile.ZipFile(args.archive) as source:
            audit(source, args.reference, args.require_references)
    except (ValueError, KeyError, TypeError, IndexError, AttributeError, ArithmeticError, csv.Error,
            OSError, zipfile.BadZipFile, RuntimeError, ET.ParseError) as error:
        sys.exit("Prüfung abgebrochen · " + str(error))
