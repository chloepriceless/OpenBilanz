"""Offline developer tests for OpenBilanz. No signing, printing or submission."""
import argparse
import ctypes as ct
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from contextlib import contextmanager
from zipfile import BadZipFile, ZipFile

ROOT = Path(__file__).resolve().parents[1]
YEARS = {"6.9": "2025-04-01", "6.10": "2026-04-01"}
CASES = {"Jahresabschluss", "Steuerbilanz", "Vorlaeufig", "Eroeffnung", "UG",
         "gGmbH", "Verlust", "Ueberleitung", "Anlage", "Ausgeglichen", "Rumpfjahr",
         "EroeffnungAnlage", "MicroUeberleitung", "EroeffnungOhneSteuernummer"}
NUMBER = "5133081508159"  # fixed synthetic fixture, no real books
BUSINESS_ID = "DE123456788-00001"  # published ERiC manual example for format checks
BILANZ = "{http://rzf.fin-nrw.de/RMS/EBilanz/2016/XMLSchema}"
INSTANCE = "{http://www.xbrl.org/2003/instance}"
RESULT = "{http://www.elster.de/EricXML/1.1/EricBearbeiteVorgang}"
FLAGS = (1 << 1) | (1 << 7)  # ERIC_VALIDIERE and ERIC_PRUEFE_HINWEISE only
RULE_ERROR = 610001002


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fixtures(use_stdin):
    if use_stdin:
        data = sys.stdin.buffer.read(4_000_001)
    else:
        data = subprocess.run(["node", "--import", "tsx", "tests/eric-cases.ts"],
                              cwd=ROOT, check=True, stdout=subprocess.PIPE, timeout=60).stdout
    require(len(data) <= 4_000_000, "Testdaten zu groß.")
    cases = json.loads(data)
    require(isinstance(cases, dict) and set(cases) == {"version", *YEARS},
            "Unvollständige Testdaten.")
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", cases["version"]), "Version prüfen.")
    for edition, date in YEARS.items():
        group = cases[edition]
        require(isinstance(group, dict) and set(group) == CASES, "Testfälle fehlen.")
        gcd = "{http://www.xbrl.de/taxonomies/de-gcd-" + date + "}"
        for name, xml in group.items():
            require(isinstance(xml, str) and "<!DOCTYPE" not in xml and "<!ENTITY" not in xml,
                    "Unzulässige Testdaten.")
            doc = ET.fromstring(xml)
            xbrl = doc.find(INSTANCE + "xbrl")
            require(doc.tag == BILANZ + "EBilanz" and doc.get("version") == "000002"
                    and len(doc) == 2 and xbrl is not None, "E-Bilanz-Hülle prüfen.")
            office_only = name == "EroeffnungOhneSteuernummer"
            identity = ("Testbetrieb GmbH Testweg 1 12345 Musterstadt" if office_only else NUMBER)
            st13 = xbrl.find(".//" + gcd + "genInfo.company.id.idNo.type.companyId.ST13")
            require({e.text for e in xbrl.iter(INSTANCE + "identifier")} == {identity}
                    and st13 is not None and st13.text == (None if office_only else NUMBER)
                    and xbrl.findtext(".//" + gcd + "genInfo.company.id.idNo.type.companyId.BF4") == NUMBER[:4]
                    and xbrl.findtext(gcd + "genInfo.company.id.name", "").startswith("Testbetrieb ")
                    and xbrl.findtext(gcd + "genInfo.company.id.location.city") == "Musterstadt",
                    "Nur die festgelegten synthetischen Testfälle sind zugelassen.")
            business_id = xbrl.find(".//" + gcd + "genInfo.company.id.idNo.type.companyId.STWID")
            require(business_id is not None and
                    business_id.text == (BUSINESS_ID if name == "Steuerbilanz" else None),
                    "Unerwartete W-IdNr. in Testdaten.")
            require(doc.findtext(BILANZ + "stichtag") ==
                    ("20260101" if name.startswith("Eroeffnung") else "20261231"),
                    "Unerwarteter Stichtag.")
            # Keep the original namespace prefixes used in QName-valued XBRL facts.
            group[name] = xml[xml.index("<EBilanz "):].strip()
    return cases


def manufacturer():
    file = os.environ.get("OB_ERIC_ID_FILE")
    require(file, "OB_ERIC_ID_FILE mit der zugeteilten Hersteller-ID für OpenBilanz fehlt.")
    with Path(file).open("rb") as stream:
        raw = stream.read(16)
    require(re.fullmatch(rb"[0-9]{5}(?:\r?\n)?", raw)
            and raw.strip() not in (b"00000", b"74931"),
            "Eigene fünfstellige Hersteller-ID erforderlich. Keine Beispiel-ID verwenden.")
    return raw.strip().decode("ascii")


def envelope(payload, version, maker, ticket):
    # The header describes the procedure required by the schema. Only the API
    # flags control the operation. Do not write the envelope to a file.
    address = "Testbetrieb GmbH;Testweg;1;;;12345;Musterstadt;Deutschland;;test@example.org"
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<Elster xmlns="http://www.elster.de/elsterxml/schema/v11">
  <TransferHeader version="11">
    <Verfahren>ElsterBilanz</Verfahren><DatenArt>Bilanz</DatenArt>
    <Vorgang>send-Auth</Vorgang><Testmerker>700000004</Testmerker>
    <HerstellerID>{maker}</HerstellerID><DatenLieferant>{address}</DatenLieferant>
    <Datei><Verschluesselung>CMSEncryptedData</Verschluesselung>
      <Kompression>GZIP</Kompression><TransportSchluessel/></Datei>
    <VersionClient>OpenBilanz {version}</VersionClient>
  </TransferHeader>
  <DatenTeil><Nutzdatenblock>
    <NutzdatenHeader version="11">
      <NutzdatenTicket>{ticket}</NutzdatenTicket><Empfaenger id="F">{NUMBER[:4]}</Empfaenger>
      <Hersteller><ProduktName>OpenBilanz</ProduktName><ProduktVersion>{version}</ProduktVersion></Hersteller>
      <DatenLieferant>{address}</DatenLieferant>
    </NutzdatenHeader>
    <Nutzdaten>{payload}</Nutzdaten>
  </Nutzdatenblock></DatenTeil>
</Elster>'''.encode()


def controls(group):
    for name, payload in group.items():
        yield name, payload, None
    original = group["Jahresabschluss"]
    missing, n = re.subn(r'(<de-gcd:genInfo\.company\.id\.location\.city [^>]+)>Musterstadt</[^>]+>',
                         r'\1 xsi:nil="true"/>', original)
    require(n == 1, "Negativkontrolle Firmensitz nicht möglich.")
    yield "Ort fehlt", missing, "170205051"
    wrong = original.replace("<stichtag>20261231</stichtag>", "<stichtag>20261230</stichtag>")
    require(wrong != original, "Negativkontrolle Stichtag nicht möglich.")
    yield "Stichtag weicht ab", wrong, "170205022"


def verdict(code, raw, expected, ticket):
    if not raw:
        return False, []
    doc = ET.fromstring(raw)
    require(doc.tag == RESULT + "EricBearbeiteVorgang", "Unerwartetes ERiC-Antwortformat.")
    findings = [e.text for e in doc.iter() if e.tag in
                (RESULT + "FachlicheFehlerId", RESULT + "FachlicheHinweisId")]
    ids = [value for value in findings if re.fullmatch(r"[0-9]{9}", value or "")]
    if expected:
        # A control must identify exactly this payload and exactly this error.
        tickets = [e.text for e in doc.iter(RESULT + "Nutzdatenticket")]
        ok = (code == RULE_ERROR and len(doc) == 1 and findings == [expected] and
              doc[0].tag == RESULT + "FehlerRegelpruefung" and
              tickets == [ticket] and doc[0].findtext(RESULT + "Nutzdatenticket") == ticket and
              doc[0].findtext(RESULT + "FachlicheFehlerId") == expected)
    else:
        ok = (code == 0 and len(doc) == 1 and doc[0].tag == RESULT + "Erfolg" and not findings
              and all(e.tag in (RESULT + "Telenummer", RESULT + "Ordnungsbegriff") for e in doc[0]))
    return ok, ids


@contextmanager
def runtime():
    require(sys.platform in ("linux", "darwin"), "Prüflauf für Linux oder macOS verwenden.")
    folder = Path(os.environ.get("OB_ERIC_LIB", ""))
    require(folder.is_absolute() and (folder / "plugins").is_dir(),
            "OB_ERIC_LIB muss auf das absolute lib-Verzeichnis des Originalpakets zeigen.")
    suffix = "dylib" if sys.platform == "darwin" else "so"
    ct.CDLL(str(folder / ("libericxerces." + suffix)), mode=ct.RTLD_GLOBAL)
    api = ct.CDLL(str(folder / ("libericapi." + suffix)))
    string, handle, integer = ct.c_char_p, ct.c_void_p, ct.c_int

    def bind(name, result, *args):
        method = getattr(api, "Eric" + name)
        method.argtypes, method.restype = args, result

    bind("Initialisiere", integer, string, string)
    bind("Beende", integer)
    bind("SystemCheck", integer)
    bind("Version", integer, handle)
    bind("RueckgabepufferErzeugen", handle)
    bind("RueckgabepufferInhalt", string, handle)
    bind("RueckgabepufferFreigeben", integer, handle)
    for check in ("PruefeBuFaNummer", "PruefeSteuernummer", "PruefeIBAN",
                  "PruefeWIdNr", "PruefeBIC"):
        bind(check, integer, string)
    bind("BearbeiteVorgang", integer, string, string, ct.c_uint32, handle, handle,
         handle, handle, handle)
    with tempfile.TemporaryDirectory(prefix="openbilanz-eric-") as log:
        rc = api.EricInitialisiere(bytes(folder / "plugins"), os.fsencode(log))
        require(rc == 0, f"ERiC-Initialisierung fehlgeschlagen ({rc}).")
        try:
            yield api
        finally:
            require(api.EricBeende() == 0, "ERiC konnte nicht beendet werden.")


@contextmanager
def buffer(api):
    ptr = api.EricRueckgabepufferErzeugen()
    require(ptr, "Kein ERiC-Rückgabepuffer.")
    try:
        yield ptr
    finally:
        require(api.EricRueckgabepufferFreigeben(ptr) == 0, "ERiC-Puffer nicht freigegeben.")


def system_check(api):
    rc = api.EricSystemCheck()
    require(rc == 0, f"ERiC-Systemcheck fehlgeschlagen ({rc}).")
    with buffer(api) as out:
        require(api.EricVersion(out) == 0, "Versionsabfrage fehlgeschlagen.")
        root = ET.fromstring(api.EricRueckgabepufferInhalt(out))
    versions = {e.findtext("{*}Name", "").lower(): e.findtext("{*}Produktversion", "")
                for e in root.findall("{*}Bibliothek")}
    modules = set()
    for edition in YEARS:
        marker = "checkbilanz_" + edition.replace(".", "_") + "."
        match = next((name for name in versions if marker in name), None)
        if match:
            modules.add(edition)
        print("Bilanz", edition, versions[match] if match else "kein Prüfmodul")
    checks = [
        (api.EricPruefeBuFaNummer, NUMBER[:4], "0000", 610001038),
        (api.EricPruefeSteuernummer, NUMBER, "5133081508158", 610001034),
        (api.EricPruefeIBAN, "DE89370400440532013000", "DE89370400440532013001", 610001504),
        (api.EricPruefeIBAN, "AT111234567890123456", "AT5012345678901234567", 610001503),
        (api.EricPruefeWIdNr, BUSINESS_ID, "DE123456789-00001", 610001525),
        (api.EricPruefeWIdNr, "DE123456788-00002", "DE123456788-00000", 610001525),
        (api.EricPruefeBIC, "COBADEFF", "TESTZZ00", 610001511),
    ]
    for fun, good, bad, error in checks:
        require(fun(good.encode()) == 0 and fun(bad.encode()) == error,
                "Kontrollpaar fehlgeschlagen bei " + fun.__name__)
    print("Systemcheck und", len(checks), "Kontrollpaare erfolgreich.")
    return modules


def offices(api):
    """Filter the public BZSt GemFA directory. Input is a ZIP on stdin."""
    data = sys.stdin.buffer.read(8_000_001)
    require(len(data) <= 8_000_000, "GemFA-Datei zu groß.")
    with ZipFile(BytesIO(data)) as archive:
        files = archive.infolist()
        require(len(files) == 1 and files[0].file_size <= 64_000_000 and
                re.fullmatch(r"GemFA_Export_[0-9]{8}_[0-9]{4}\.xml", files[0].filename),
                "Originale GemFA-Exportdatei des BZSt erforderlich.")
        xml = archive.read(files[0])
    require(b"<!DOCTYPE" not in xml and b"<!ENTITY" not in xml, "Unzulässige GemFA-Daten.")
    ns = "{http://www.itzbund.de/GEMFA/Export/01}"
    directory = ET.fromstring(xml).findall(ns + "FinanzamtListe/" + ns + "Finanzamt")
    numbers = {e.get("BuFaNr", "") for e in directory}
    require(len(numbers) == len(directory) and len(numbers) > 500 and
            all(re.fullmatch(r"[0-9]{4}", n) for n in numbers), "GemFA-Daten prüfen.")
    valid = []
    for number in sorted(numbers):
        rc = api.EricPruefeBuFaNummer(number.encode("ascii"))
        require(rc in (0, 610001038), f"Prüfung der Finanzämter fehlgeschlagen ({rc}).")
        if rc == 0:
            valid.append(number)
    require(len(valid) > 500, "Unvollständige Empfängerliste.")
    print("// BZSt GemFA", files[0].filename, "· ZIP SHA-256", sha256(data).hexdigest())
    print("// https://www.bzst.de/DE/Service/Behoerdenwegweiser/Finanzamtsuche/finanzamtsuche.html")
    print("// Generate with python3 scripts/eric-check.py offices < gemfa.zip and review the diff.")
    print("const offices = new Set(\n  `" + "\n".join(
        " ".join(valid[i:i+18]) for i in range(0, len(valid), 18)) + "`.split(/\\s+/)\n)")
    print("\nexport function knownOffice(code: string) {\n  return offices.has(code)\n}")


def validate(api, edition, data, maker):
    passed = True
    for index, (name, payload, expected) in enumerate(controls(data[edition]), 1):
        ticket = edition.replace(".", "") + f"{index:02d}"
        xml = envelope(payload, data["version"], maker, ticket)
        with buffer(api) as out, buffer(api) as server:
            rc = api.EricBearbeiteVorgang(xml, ("Bilanz_" + edition).encode(), FLAGS,
                                         None, None, None, out, server)
            require(not api.EricRueckgabepufferInhalt(server), "Unerwartete Serverantwort.")
            ok, ids = verdict(rc, api.EricRueckgabepufferInhalt(out), expected, ticket)
        print(name, "OK" if ok else "FEHLER", "ERiC", rc, *ids)
        passed &= ok
    require(passed, "Mindestens ein Fehler, Hinweis oder abweichender Kontrollfall.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["prepare", "system", "offices", *YEARS])
    parser.add_argument("--stdin", action="store_true", help="Ausgabe von tests/eric-cases.ts einlesen")
    args = parser.parse_args()
    os.umask(0o077)
    if args.mode == "offices":
        with runtime() as api:
            offices(api)
        return
    if args.mode != "system":
        data = fixtures(args.stdin)
        if args.mode == "prepare":
            for ed in YEARS:
                print(ed, len(list(controls(data[ed]))), "Testfälle vorbereitet. Kein ERiC-Lauf.")
            return
    with runtime() as api:
        modules = system_check(api)
        if args.mode == "system":
            print("Keine E-Bilanz-Plausibilitätsprüfung.")
            return
        require(args.mode in modules, "Das angeforderte Prüfmodul ist nicht vorhanden.")
        validate(api, args.mode, data, manufacturer())
    print("Lokale ERiC-Plausibilitätsprüfung abgeschlossen. Keine Übermittlung.")


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        if not stream.isatty():
            stream.reconfigure(encoding="utf-8", errors="backslashreplace")
    try:
        main()
    except (OSError, ValueError, TypeError, ET.ParseError, AttributeError, BadZipFile,
            subprocess.SubprocessError) as error:
        # Never echo the envelope, source file contents or full ERiC messages.
        print("Abbruch.", str(error) if type(error) is ValueError else type(error).__name__,
              file=sys.stderr)
        sys.exit(1)
