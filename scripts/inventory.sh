#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lab-context.sh
lab_identify
umask 077
: "${1:?Path direktori inventaris baru di luar repo}"
[[ $1 == /* ]]
mkdir -m 700 -- "$1"
printf '%s\n' "$LAB_CLUSTER_ID" > "$1/linode-cluster-id"
printf '%s\n' "$LAB_SYSTEM_UID" > "$1/kube-system-uid"
lab_kubectl get nodes -o custom-columns='NAME:.metadata.name,ID:.spec.providerID,CPU:.status.allocatable.cpu,RAM:.status.allocatable.memory' > "$1/nodes.txt"
lab_kubectl get pv -o custom-columns='NAME:.metadata.name,NAMESPACE:.spec.claimRef.namespace,CLAIM:.spec.claimRef.name,RECLAIM:.spec.persistentVolumeReclaimPolicy,ID:.spec.csi.volumeHandle' > "$1/volumes.txt"
lab_kubectl get pvc -A -o wide > "$1/claims.txt"
lab_kubectl get svc -A -o wide > "$1/services.txt"
lab_kubectl get volumeattachment > "$1/attachments.txt"
date -u +%FT%TZ > "$1/time-utc"
printf '%s\n' 'Inventaris Kubernetes selesai. Cocokkan ID di Cloud Manager dan simpan tarif/keputusan biaya pada direktori inventaris.'
