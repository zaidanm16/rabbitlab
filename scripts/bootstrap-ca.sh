#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lab-context.sh
lab_mutation
: "${LAB_CA_CERT:?Path ke sertifikat CA RabbitLab}"
: "${LAB_CA_KEY:?Path ke private key CA RabbitLab}"
if ! lab_kubectl -n cert-manager get secret rabbitlab-ca >/dev/null 2>&1; then
  lab_kubectl -n cert-manager create secret tls rabbitlab-ca --cert="$LAB_CA_CERT" --key="$LAB_CA_KEY"
fi
for namespace in rabbitlab rabbitlab-vault rabbitmq-system; do
  lab_kubectl -n "$namespace" create configmap rabbitlab-trust --from-file=ca.crt="$LAB_CA_CERT" --dry-run=client -o yaml |
    lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f -
done
lab_kubectl -n rabbitlab create secret generic vault-ca --from-file=ca.crt="$LAB_CA_CERT" --dry-run=client -o yaml |
  lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f -
