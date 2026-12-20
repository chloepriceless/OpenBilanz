#!/usr/bin/env bash
# ===========================================================================
# setup-pyodide.sh  -  laedt Pyodide + Arelle fuer die Browser-Validierung
# ---------------------------------------------------------------------------
# EXPERIMENTELL (siehe ROADMAP, Abschnitt 2). Stellt die vollstaendige
# E-Bilanz-Validierung gegen die amtliche Taxonomie rein im Browser bereit -
# ohne Server, ohne Datenabfluss. Die Assets landen in public/pyodide/ und
# public/wheels/ (beide gitignored); zusammen mehrere hundert MB, einmalig.
#
# Voraussetzungen: curl, tar (bzip2), python3 mit pip.
# Aufruf:  ./tools/setup-pyodide.sh
# ===========================================================================
set -eu

PYODIDE_VERSION="0.29.4"
# GitHub Release-Asset pyodide-0.29.4.tar.bz2 (Vollversion, nicht core).
PYODIDE_SHA256="10a44a5f851396bbd7bce73ebae7168aced12fed004dd9c3f92fa59f8887cfa6"
ARELLE_VERSION="2.41.0"

# Git for Windows typically exposes the Python 3 interpreter as python.exe.
PYTHON_BIN=python3
if [ "${OS:-}" = "Windows_NT" ] && command -v python >/dev/null 2>&1; then
  PYTHON_BIN=python
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PYODIDE_DIR="$ROOT/public/pyodide"
TMP_DIR="$(mktemp -d "$ROOT/public/.setup.XXXXXXXX")"
trap 'rm -rf "$TMP_DIR"' EXIT
WHEELS_DIR="$TMP_DIR/wheels"
TAX_DIR="$ROOT/public/taxonomie"

echo ""
echo "  OpenBilanz - Pyodide/Arelle-Setup (experimentell)"
echo ""

# --- 1. Pyodide-Laufzeit + Python-Pakete -----------------------------------
if [ ! -e "$PYODIDE_DIR" ]; then
  TARBALL="pyodide-$PYODIDE_VERSION.tar.bz2"
  URL="https://github.com/pyodide/pyodide/releases/download/$PYODIDE_VERSION/$TARBALL"
  echo "  Lade Pyodide $PYODIDE_VERSION (mehrere hundert MB) ..."
  curl -L --fail -o "$TMP_DIR/$TARBALL" "$URL"
  "$PYTHON_BIN" - "$TMP_DIR/$TARBALL" "$PYODIDE_SHA256" <<'PYHASH'
import hashlib, sys
digest = hashlib.sha256()
with open(sys.argv[1], 'rb') as archive:
    for block in iter(lambda: archive.read(1024 * 1024), b''):
        digest.update(block)
if digest.hexdigest() != sys.argv[2]:
    sys.exit('  FEHLER: SHA-256 des Pyodide-Downloads stimmt nicht.')
PYHASH
  echo "  Entpacke ..."
  tar -xjf "$TMP_DIR/$TARBALL" -C "$TMP_DIR"
  mv "$TMP_DIR/pyodide" "$PYODIDE_DIR/"
  echo "  Pyodide -> public/pyodide/"
fi
echo ""

"$PYTHON_BIN" - "$PYODIDE_DIR" <<'PYVERIFY'
import hashlib, pathlib, sys
expected = {'pyodide.js': '7be9e63eddf6bd8786a5ab71c8689c35731d187e3415fe58d7cb95423b50421a',
            'pyodide.asm.js': 'fe75e97ef2c7a10c41f23b96344c553c7c1c62821bb206080dbb24941c06d5f3',
            'pyodide.asm.wasm': '10090fe41e019ae669d512e1f747021a8db2aaab0f6dd6f85fa9368c55d681e3',
            'pyodide-lock.json': '14d2c2dba101277999e17135e653d8f15389ad1437f53eae213bf0c3cdff723d',
            'python_stdlib.zip': '92cb24faa546818f3ef4050fd5bd2b6487bd2042efed2113af141d035f30efb4'}
for name, sha in expected.items():
    path = pathlib.Path(sys.argv[1]) / name
    if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != sha:
        sys.exit("Pyodide unvollständig oder verändert: " + name)
PYVERIFY

# --- 2. Arelle + reine Python-Abhaengigkeiten (Wheels) ---------------------
echo "  Lade Arelle $ARELLE_VERSION und Abhaengigkeiten ..."
mkdir -p "$WHEELS_DIR"
cat > "$TMP_DIR/requirements.txt" <<'PINS'
arelle_release==2.41.0 --hash=sha256:9b480545e72064ce0ac955e7a38107c2985d6141f76da8c8f467f25863189c82
bottle==0.13.4 --hash=sha256:045684fbd2764eac9cdeb824861d1551d113e8b683d8d26e296898d3dd99a12e
et_xmlfile==2.0.0 --hash=sha256:7a91720bc756843502c3b7504c77b8fe44217c85c537d85037f0f536151b2caa
filelock==3.29.0 --hash=sha256:96f5f6344709aa1572bbf631c640e4ebeeb519e08da902c39a001882f30ac258
isodate==0.7.2 --hash=sha256:28009937d8031054830160fce6d409ed342816b543597cece116d966c6d99e15
jaconv==0.5.0 --hash=sha256:2914114fe761ca49fc7089e25e6ad4a400c26f262ffce84e13b176916b71610a
openpyxl==3.1.5 --hash=sha256:5282c12b107bffeef825f4617dc029afaf41d0ea60823bbb665ef3079dc79de2
truststore==0.10.4 --hash=sha256:adaeaecf1cbb5f4de3b1959b42d41f6fab57b2b1666adb59e89cb0b53361d981
PINS
"$PYTHON_BIN" -m pip download --require-hashes --no-deps --only-binary=:all: --dest "$WHEELS_DIR" -r "$TMP_DIR/requirements.txt"
# Native GUI-Bibliotheken aus dem Arelle-Wheel entfernen (TkTable o. ae.):
# reine Linux/Mac/Windows-Binaries, die Pyodide nicht laden kann und die fuer
# die kopflose Validierung nicht gebraucht werden.
"$PYTHON_BIN" - "$WHEELS_DIR" <<'PY'
import zipfile, glob, os, sys
wd = sys.argv[1]
treffer = glob.glob(os.path.join(wd, 'arelle_release-*.whl'))
if treffer:
    src = treffer[0]; tmp = src + '.tmp'
    def strip(n): return n.startswith('arelle/resources/libs/')
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as zout:
        for it in zin.infolist():
            if strip(it.filename):
                continue
            data = zin.read(it.filename)
            if it.filename.endswith('.dist-info/RECORD'):
                lines = [l for l in data.decode('utf-8').splitlines()
                         if l and not strip(l.split(',')[0])]
                data = ('\n'.join(lines) + '\n').encode('utf-8')
            zout.writestr(it, data)
    os.replace(tmp, src)
    print('  Arelle-Wheel bereinigt (native GUI-Bibliotheken entfernt)')
PY
# Manifest fuer den Web-Worker (Liste der .whl-Dateien)
"$PYTHON_BIN" - "$WHEELS_DIR" <<'PYLIST'
import sys, json, pathlib
root = pathlib.Path(sys.argv[1])
(root / "wheels.json").write_text(json.dumps(sorted(p.name for p in root.glob("*.whl"))))
PYLIST
mkdir -p "$ROOT/public/wheels"
mv "$WHEELS_DIR"/*.whl "$ROOT/public/wheels/"
mv "$WHEELS_DIR/wheels.json" "$ROOT/public/wheels/"

bash "$ROOT/tools/setup-taxonomie.sh"
mkdir -p "$TAX_DIR"
cp "$ROOT/taxonomie/taxonomy-6.9.zip" "$TMP_DIR/taxonomie.zip"
mv "$TMP_DIR/taxonomie.zip" "$TAX_DIR/taxonomie.zip"
echo "  Fertig. Die vollstaendige Taxonomie-Pruefung (Arelle) steht nun"
echo "  experimentell in der E-Bilanz-Ansicht des Website-Modus bereit."
echo ""
