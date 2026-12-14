#!/usr/bin/env bash
# ===========================================================================
# setup-pdf-lib.sh  -  laedt pdf-lib + sRGB-ICC + freie Schrift fuer ZUGFeRD
# ---------------------------------------------------------------------------
# Stellt die Bausteine bereit, mit denen OpenBilanz ZUGFeRD-/Factur-X-PDFs
# (PDF mit eingebetteter CII-XML) im Browser erzeugen kann. Die Assets landen
# in public/vendor/ und werden NICHT zur Laufzeit aus dem Netz nachgeladen.
#
# Bereitgestellt wird:
#   - pdf-lib (MIT, ca. 1 MB unminified / 300 KB gzipped)
#   - sRGB-IEC61966-2.1 ICC-Profil (Public Domain, ca. 3 KB)
#   - Liberation Sans (SIL-OFL, freie Schrift, ca. 200 KB pro Schnitt)
#
# Voraussetzungen: curl, sha256sum (oder shasum -a 256).
# Aufruf:  ./tools/setup-pdf-lib.sh
# ===========================================================================
set -euo pipefail

PDFLIB_VERSION="1.17.1"
# SHA-256 des erwarteten Downloads (Supply-Chain-Schutz gegen kompromittiertes CDN/MITM).
# Verifiziert gegen den gepinnten npm-Stand pdf-lib@1.17.1 (dist/pdf-lib.min.js, byte-identisch).
PDFLIB_SHA256="0f9a5cad07941f0826586c94e089d89b918c46e5c17cf2d5a3c6f666e3bc694f"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VENDOR_DIR="$ROOT/public/vendor"

mkdir -p "$VENDOR_DIR"

# Hash-Plausibilitaet, plattformunabhaengig
sha256() {
  if command -v sha256sum > /dev/null 2>&1; then sha256sum "$1" | awk '{print $1}';
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}

echo ""
echo "  OpenBilanz - pdf-lib + ICC + Schrift fuer ZUGFeRD-Hybrid-PDF"
echo ""

stage="$(mktemp -d "$VENDOR_DIR/.assets.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
asset() {
  local target="$VENDOR_DIR/$1" source="$3" candidate="$VENDOR_DIR/$1"
  if [ ! -f "$target" ]; then
    candidate="$stage/$1"
    case "$source" in
      https://*) curl -fSL -o "$candidate" "$source" ;;
      *) cp "$source" "$candidate" ;;
    esac
  fi
  if [ "$(sha256 "$candidate")" != "$2" ]; then
    echo "FEHLER: Unerwartete SHA-256 für $1." >&2
    exit 1
  fi
  if [ "$candidate" != "$target" ]; then mv "$candidate" "$target"; fi
}

asset pdf-lib.min.js "$PDFLIB_SHA256" "https://unpkg.com/pdf-lib@$PDFLIB_VERSION/dist/pdf-lib.min.js"
asset sRGB.icc 0a8a33aea66a6f154a5642ebe168ef287e73265d9f7b51c42a45e6eedbacda7a "https://github.com/saucecontrol/Compact-ICC-Profiles/raw/refs/heads/master/profiles/sRGB-v2-micro.icc"
asset LiberationSans-Bold.ttf 788abee4c806d660e8aee46689dd8540cd4bb98da03dcc9d171ce3efd99a9173 "$ROOT/v3/apps/web/fonts/LiberationSans-Bold.ttf"
asset LiberationSans-LICENSE.txt 93fed46019c38bbe566b479d22148e2e8a1e85ada614accb0211c37b2c61c19b "$ROOT/v3/apps/web/fonts/LiberationSans-LICENSE.txt"
asset LiberationSans-Regular.ttf 76d04c18ea243f426b7de1f3ad208e927008f961dc5945e5aad352d0dfde8ee8 "$ROOT/v3/apps/web/fonts/LiberationSans-Regular.ttf"

# --- 4. Lizenzhinweise mit ablegen -----------------------------------------
cat > "$VENDOR_DIR/LIZENZEN.md" <<'EOF'
# Drittquellen in public/vendor/

Dieses Verzeichnis enthaelt extern gepflegte Assets, die fuer die ZUGFeRD-PDF-
Erzeugung benoetigt werden. Sie werden lokal bereitgestellt (nicht zur Laufzeit
aus dem Netz nachgeladen) - das ist Kernprinzip der OpenBilanz-Architektur.

## pdf-lib.min.js
- Lizenz: MIT
- Quelle: https://github.com/Hopding/pdf-lib

## sRGB.icc
- Lizenz: Public Domain / freie Verwendung (kompakte sRGB-Variante)
- Quelle: https://github.com/saucecontrol/Compact-ICC-Profiles

## LiberationSans-*.ttf
- Lizenz: SIL Open Font License 1.1 (Volltext: LiberationSans-LICENSE.txt)
- Quelle: https://github.com/liberationfonts/liberation-fonts (Release 2.1.5)
EOF

echo ""
echo "  Fertig. Assets liegen in public/vendor/:"
ls -la "$VENDOR_DIR"
echo ""
echo "  Hinweis: index.html laedt pdf-lib.min.js erst, wenn der Knopf"
echo "  'ZUGFeRD-PDF herunterladen' im Rechnungs-Editor angeklickt wird"
echo "  (lazy load), damit der Erstaufruf von OpenBilanz schlank bleibt."
echo ""
