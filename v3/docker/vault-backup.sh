#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
name="ob-vault-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
docker compose -p openbilanz-vault -f docker/vault.yaml run --rm --no-deps -T -v "$PWD/backups:/backup" -e "OB_VAULT_BACKUP=/backup/$name" vault backup
test -s "backups/$name"
find backups -type f -name 'ob-vault-????????T??????Z.sqlite' -mtime +29 -delete
