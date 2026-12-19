#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lab-context.sh
dry=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry=1 ;;
    *) printf 'Opsi tidak dikenal: %s\n' "$arg" >&2; exit 2 ;;
  esac
done
if ((dry)); then lab_identify; else lab_mutation; fi
: "${LAB_CA_CERT:?Path ke sertifikat CA RabbitLab}"
: "${LAB_CA_KEY:?Path ke private key CA RabbitLab}"
if ((dry)); then
  printf 'DRY-RUN secret tls cert-manager/rabbitlab-ca <- %s, %s\n' "$LAB_CA_CERT" "$LAB_CA_KEY"
  for namespace in rabbitlab rabbitlab-vault rabbitmq-system observability; do
    printf 'DRY-RUN configmap %s/rabbitlab-trust <- %s\n' "$namespace" "$LAB_CA_CERT"
  done
  printf 'DRY-RUN secret rabbitlab/vault-ca <- %s\n' "$LAB_CA_CERT"
  exit 0
fi
if ! lab_kubectl -n cert-manager get secret rabbitlab-ca >/dev/null 2>&1; then
  lab_kubectl -n cert-manager create secret tls rabbitlab-ca --cert="$LAB_CA_CERT" --key="$LAB_CA_KEY"
fi
for namespace in rabbitlab rabbitlab-vault rabbitmq-system observability; do
  lab_kubectl -n "$namespace" create configmap rabbitlab-trust --from-file=ca.crt="$LAB_CA_CERT" --dry-run=client -o yaml |
    lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f -
done
lab_kubectl -n rabbitlab create secret generic vault-ca --from-file=ca.crt="$LAB_CA_CERT" --dry-run=client -o yaml |
  lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f -
