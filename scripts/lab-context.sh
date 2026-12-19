#!/usr/bin/env bash
# Source in Bash after comparing these values with Cloud Manager and the initial inventory.
set -euo pipefail
: "${LAB_CONFIG:?Set explicit RabbitLab kubeconfig path}"
: "${LAB_ENDPOINT:?Set recorded API server HTTPS URL}"
: "${LAB_SYSTEM_UID:?Set recorded kube-system UID}"
: "${LAB_CLUSTER_ID:?Set verified numeric Linode LKE cluster ID}"
[[ -f "$LAB_CONFIG" && "$LAB_ENDPOINT" == https://* && "$LAB_CLUSTER_ID" =~ ^[0-9]+$ ]]
lab_kubectl() { command kubectl --kubeconfig="$LAB_CONFIG" --request-timeout=20s "$@"; }
lab_identify() {
  [[ $(lab_kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}') == "$LAB_ENDPOINT" ]]
  [[ $(lab_kubectl get namespace kube-system -o jsonpath='{.metadata.uid}') == "$LAB_SYSTEM_UID" ]]
  if [[ -n ${LAB_NAMESPACE_UID:-} ]]; then
    [[ $(lab_kubectl get namespace rabbitlab -o jsonpath='{.metadata.uid}') == "$LAB_NAMESPACE_UID" ]]
  fi
}
lab_mutation() {
  lab_identify
  [[ ${RABBITLAB_APPLY:-} == "$LAB_CLUSTER_ID:$LAB_SYSTEM_UID" ]] ||
    { printf '%s\n' 'Untuk perubahan yang telah disetujui, set RABBITLAB_APPLY ke LAB_CLUSTER_ID:LAB_SYSTEM_UID.' >&2; return 1; }
}
