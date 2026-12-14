#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
name="ob-vault-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
docker compose -p openbilanz-vault -f docker/vault.yaml run --rm --no-deps -T -v "$PWD/backups:/backup" -e "OB_VAULT_BACKUP=/backup/$name" vault backup
test -s "backups/$name"
(cd backups && sha256sum "$name" > "$name.sha256" && sha256sum -c "$name.sha256")
find backups -type f -name 'ob-vault-????????T??????Z.sqlite.sha256' -mtime +29 -exec sh -c 'for f do rm -f "${f%.sha256}" "$f"; done' sh {} +
