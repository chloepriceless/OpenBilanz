#!/usr/bin/env bash
# ============================================================================
# setup-taxonomie.sh - laedt die amtliche E-Bilanz-Taxonomie herunter
# ----------------------------------------------------------------------------
# Die Taxonomie wird fuer die Validierung der E-Bilanz benoetigt
# (lib/validate.js). Sie ist ~53 MB gross und wird daher NICHT im Repository
# mitgeliefert.
#
# Die amtliche Veroeffentlichung erfolgt durch die Finanzverwaltung; das ZIP
# wird hier von xbrl.de bezogen. Bei einer neuen Taxonomie-Version die URL
# anpassen und v3/packages/fachlogik/taxonomie.js abgleichen.
# ============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-6.9}" in
  6.9)
    URL="https://www.xbrl.de/german-gaap-taxonomy-v6.9-2025-04-01.zip"
    erwartet="4c2572b438e7c1b04119d2c6363bc9b07605ddb1a14731dec10a3a0900d7bfc9"
    ;;
  6.10)
    URL="https://www.xbrl.de/german-gaap-taxonomy-v6.10-2026-04-01.zip"
    erwartet="8e5ceb61a65aa46c6b1b6d86dce2a207ebfae1fecdbb4012687ac2316b258457"
    ;;
  *) echo "Aufruf: $0 [6.9|6.10]" >&2; exit 1 ;;
esac
ZIEL="taxonomie/taxonomy-${1:-6.9}.zip"
mkdir -p taxonomie
erwartet="${TAXONOMIE_SHA256:-$erwartet}"
datei="$ZIEL"
if [ ! -f "$ZIEL" ]; then
  datei="$(mktemp "$ZIEL.part.XXXXXXXX")"
  trap 'rm -f "$datei"' EXIT
  if command -v curl >/dev/null 2>&1; then
    curl -fSL -o "$datei" "$URL"
  else
    wget -O "$datei" "$URL"
  fi
fi
if command -v sha256sum >/dev/null 2>&1; then
  hash="$(sha256sum "$datei" | awk '{print $1}')"
else
  hash="$(shasum -a 256 "$datei" | awk '{print $1}')"
fi
if [ "$hash" != "$erwartet" ]; then
  echo "FEHLER: Unerwartete SHA-256 der Taxonomie. Datei prüfen." >&2
  exit 1
fi
if [ "$datei" != "$ZIEL" ]; then
  chmod 644 "$datei"
  mv "$datei" "$ZIEL"
fi
echo "Taxonomie verifiziert: $ZIEL"
