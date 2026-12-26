#!/usr/bin/env bash
# Cria a chave que assina as sessões (uma vez). Não sobrescreve: se já existir, a AWS recusa.
# O valor vai por arquivo temporário para não aparecer na lista de processos.
set -euo pipefail
NAME="${1:-/s3-file-share/jwt-secret}"
umask 077
FILE=$(mktemp)
trap 'rm -f "$FILE"' EXIT
printf '{"Name":"%s","Type":"SecureString","Value":"%s"}' "$NAME" "$(openssl rand -hex 48)" > "$FILE"
aws ssm put-parameter --region us-east-1 --cli-input-json "file://$FILE" > /dev/null
echo "✓ Chave criada em $NAME"
