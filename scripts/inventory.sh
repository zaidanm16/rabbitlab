#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lab-context.sh
lab_identify
dry=0
raw=()
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry=1 ;;
    -*) printf 'Opsi tidak dikenal: %s\n' "$arg" >&2; exit 2 ;;
    *) raw+=("$arg") ;;
  esac
done
umask 077
: "${raw[0]:?Path direktori inventaris baru di luar repo}"
target=${raw[0]}
[[ $target == /* ]]
if ((dry)); then
  printf 'DRY-RUN inventaris ke %s\n' "$target"
  printf '  tulis linode-cluster-id=%s, kube-system-uid=%s, time-utc\n' "$LAB_CLUSTER_ID" "$LAB_SYSTEM_UID"
  printf '  kubectl get nodes, pv, pvc -A, svc -A, volumeattachment\n'
  exit 0
fi
mkdir -m 700 -- "$target"
printf '%s\n' "$LAB_CLUSTER_ID" > "$target/linode-cluster-id"
printf '%s\n' "$LAB_SYSTEM_UID" > "$target/kube-system-uid"
lab_kubectl get nodes -o custom-columns='NAME:.metadata.name,ID:.spec.providerID,CPU:.status.allocatable.cpu,RAM:.status.allocatable.memory' > "$target/nodes.txt"
lab_kubectl get pv -o custom-columns='NAME:.metadata.name,NAMESPACE:.spec.claimRef.namespace,CLAIM:.spec.claimRef.name,RECLAIM:.spec.persistentVolumeReclaimPolicy,ID:.spec.csi.volumeHandle' > "$target/volumes.txt"
lab_kubectl get pvc -A -o wide > "$target/claims.txt"
lab_kubectl get svc -A -o wide > "$target/services.txt"
lab_kubectl get volumeattachment > "$target/attachments.txt"
date -u +%FT%TZ > "$target/time-utc"
printf '%s\n' 'Inventaris Kubernetes selesai. Cocokkan ID di Cloud Manager dan simpan tarif/keputusan biaya pada direktori inventaris.'
