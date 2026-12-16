#!/usr/bin/env python3
"""
serve-website.py  -  Lokaler HTTPS-Server fuer die Website-Variante von OpenBilanz

Liefert den Ordner public/ statisch ueber HTTPS aus (Website-Modus: alle Daten
bleiben im Browser, keine serverseitige Verarbeitung). HTTPS ist noetig, damit
WebCrypto (.obz-Verschluesselung) und der Service Worker auch ueber andere
Adressen als localhost funktionieren - diese Browser-APIs verlangen einen
"sicheren Kontext".

Beim ersten Start wird unter tools/.devcert/ ein selbstsigniertes
Entwickler-Zertifikat erzeugt; der Browser zeigt dafuer einmal eine
Sicherheitswarnung, die bestaetigt werden muss. Fuer den oeffentlichen Betrieb
ist stattdessen ein echtes Zertifikat zu verwenden (z. B. Let's Encrypt).

Aufruf:  python3 tools/serve-website.py [port]      (Standard-Port: 8000)

Standardmaessig nur lokal (127.0.0.1) erreichbar. Fuer den Zugriff von einem
anderen Geraet im selben Netz (z. B. Smartphone-Test) bewusst HOST setzen:
  HOST=0.0.0.0 python3 tools/serve-website.py
"""
import functools
import hashlib
import http.server
import os
import re
import ssl
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(ROOT, 'public')
CERTDIR = os.path.join(ROOT, 'tools', '.devcert')
CERT = os.path.join(CERTDIR, 'cert.pem')
KEY = os.path.join(CERTDIR, 'key.pem')
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
# Standardmaessig nur lokal erreichbar. Fuer bewussten Netzwerk-Zugriff
# (Test von einem anderen Geraet):  HOST=0.0.0.0 python3 tools/serve-website.py
HOST = os.environ.get('HOST', '127.0.0.1')


KOPF = re.compile(r'^/\* GENERIERT - NICHT BEARBEITEN\. Quelle: \S+ \| neu erzeugen: '
                  r'node tools/sync-fachlogik\.js \| sha256:([0-9a-f]{64}) \*/\n')


def fachlogik_module(root=None):
    """Liest die Modulliste (MODULE) aus tools/sync-fachlogik.js - dieselbe
    Liste, die Node beim Abgleich verwendet, damit keine zweite Kopie veraltet."""
    root = root or ROOT
    with open(os.path.join(root, 'tools', 'sync-fachlogik.js'), encoding='utf-8') as f:
        m = re.search(r'var MODULE = \[([^\]]*)\];', f.read())
    namen = re.findall(r"'([^']+\.js)'", m.group(1)) if m else []
    if not namen:
        raise ValueError('Modulliste in tools/sync-fachlogik.js nicht gefunden.')
    return namen


def fachlogik_maengel(root=None):
    """Prueft ohne Node, ob public/shared/ alle generierten Module enthaelt und
    jede Kopie zu ihrer Quelle in v3/packages/fachlogik/ passt (Pruefsumme in
    der Kopfzeile). Fehlt die Quelle (Paket nur mit OpenBilanz 2), genuegt das
    Vorhandensein. Liefert die Liste der Maengel (leer = vollstaendig)."""
    root = root or ROOT
    quelle = os.path.join(root, 'v3', 'packages', 'fachlogik')
    ziel = os.path.join(root, 'public', 'shared')
    maengel = []
    for name in fachlogik_module(root):
        kopie = os.path.join(ziel, name)
        if not os.path.exists(kopie):
            maengel.append(name + ' (fehlt)')
            continue
        q = os.path.join(quelle, name)
        if not os.path.isdir(quelle):
            continue
        if not os.path.exists(q):
            maengel.append(name + ' (Quelle fehlt)')
            continue
        with open(kopie, encoding='utf-8') as f:
            m = KOPF.match(f.read())
        with open(q, 'rb') as f:
            soll = hashlib.sha256(f.read()).hexdigest()
        if not m or m.group(1) != soll:
            maengel.append(name + ' (veraltet)')
    return maengel


def fachlogik_spiegeln():
    """Erzeugt die Kopien der gemeinsamen Fachlogik in public/shared/.
    Quelle ist v3/packages/fachlogik/ (siehe tools/sync-fachlogik.js). Ohne
    Node wird nur geprueft, ob die vorhandenen Kopien vollstaendig und aktuell
    sind; sonst bricht der Start mit der Liste der Maengel ab."""
    try:
        subprocess.check_call(['node', os.path.join(ROOT, 'tools', 'sync-fachlogik.js')])
    except FileNotFoundError:
        try:
            maengel = fachlogik_maengel()
        except (OSError, ValueError) as e:
            sys.exit('Node.js fehlt und die Fachlogik ist nicht pruefbar: %s' % e)
        if maengel:
            sys.exit('Node.js fehlt: public/shared/ ist unvollstaendig oder veraltet (' +
                     ', '.join(maengel) + '). Einmal "node tools/sync-fachlogik.js" ausfuehren.')
    except subprocess.CalledProcessError:
        sys.exit(1)


def zertifikat_sichern():
    """Erzeugt bei Bedarf ein selbstsigniertes Entwickler-Zertifikat."""
    if os.path.exists(CERT) and os.path.exists(KEY):
        return
    os.makedirs(CERTDIR, exist_ok=True)
    print('Erzeuge selbstsigniertes Entwickler-Zertifikat ...')
    subprocess.check_call([
        'openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
        '-keyout', KEY, '-out', CERT, '-days', '825',
        '-subj', '/CN=localhost',
        '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
    ])


class Handler(http.server.SimpleHTTPRequestHandler):
    """Statischer Datei-Handler. Unterbindet Browser-Caching, damit beim
    Entwickeln/Testen stets der aktuelle Stand ausgeliefert wird."""
    extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, must-revalidate')
        super().end_headers()


def main():
    if not os.path.isdir(PUBLIC):
        sys.exit('Ordner public/ nicht gefunden.')
    fachlogik_spiegeln()
    zertifikat_sichern()

    # .webmanifest und .wasm korrekt ausliefern (WebAssembly braucht den MIME-Typ)
    Handler.extensions_map['.webmanifest'] = 'application/manifest+json'
    Handler.extensions_map['.wasm'] = 'application/wasm'

    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(CERT, KEY)
    handler = functools.partial(Handler, directory=PUBLIC)
    httpd = http.server.ThreadingHTTPServer((HOST, PORT), handler)
    httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)

    print('')
    print('  OpenBilanz (Website-Modus) laeuft ueber HTTPS.')
    print('  Im Browser oeffnen:  https://localhost:%d' % PORT)
    print('  Selbstsigniertes Zertifikat - die Browser-Warnung einmal bestaetigen.')
    if HOST not in ('127.0.0.1', 'localhost', '::1'):
        print('')
        print('  ACHTUNG: HOST=%s - der Server ist im gesamten Netzwerk' % HOST)
        print('  erreichbar. Nur in einem vertrauenswuerdigen Netz verwenden.')
    print('  Beenden mit Strg+C')
    print('')
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print('\nServer beendet.')


if __name__ == '__main__':
    main()
