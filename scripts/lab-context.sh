#!/usr/bin/env bash
# Source after comparing these values with Cloud Manager and the initial inventory.
# Compatible with bash and zsh; does not change shell options in an interactive shell.

if [[ -z ${LAB_CONFIG:-} ]]; then printf '%s\n' 'Set explicit RabbitLab kubeconfig path' >&2; return 1; fi
if [[ -z ${LAB_ENDPOINT:-} ]]; then printf '%s\n' 'Set recorded API server HTTPS URL' >&2; return 1; fi
if [[ -z ${LAB_SYSTEM_UID:-} ]]; then printf '%s\n' 'Set recorded kube-system UID' >&2; return 1; fi
if [[ -z ${LAB_CLUSTER_ID:-} ]]; then printf '%s\n' 'Set verified numeric Linode LKE cluster ID' >&2; return 1; fi
if [[ ! -f "$LAB_CONFIG" || "$LAB_ENDPOINT" != https://* || ! "$LAB_CLUSTER_ID" =~ ^[0-9]+$ ]]; then
  printf '%s\n' 'LAB_CONFIG, LAB_ENDPOINT, atau LAB_CLUSTER_ID tidak valid' >&2
  return 1
fi
lab_kubectl() { command kubectl --kubeconfig="$LAB_CONFIG" --request-timeout=20s "$@"; }
lab_identify() {
  [[ $(lab_kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}') == "$LAB_ENDPOINT" ]] || return 1
  [[ $(lab_kubectl get namespace kube-system -o jsonpath='{.metadata.uid}') == "$LAB_SYSTEM_UID" ]] || return 1
  if [[ -n ${LAB_NAMESPACE_UID:-} ]]; then
    [[ $(lab_kubectl get namespace rabbitlab -o jsonpath='{.metadata.uid}') == "$LAB_NAMESPACE_UID" ]] || return 1
  fi
}
lab_mutation() {
  lab_identify || return 1
  [[ ${RABBITLAB_APPLY:-} == "$LAB_CLUSTER_ID:$LAB_SYSTEM_UID" ]] ||
    { printf '%s\n' 'Untuk perubahan yang telah disetujui, set RABBITLAB_APPLY ke LAB_CLUSTER_ID:LAB_SYSTEM_UID.' >&2; return 1; }
}
