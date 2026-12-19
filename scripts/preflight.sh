#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
fail=0
for tool in bash curl jq kubectl helm git openssl python3 node npm go cargo uv docker; do
  if ! command -v "$tool" >/dev/null; then printf 'Tool belum tersedia %s\n' "$tool"; fail=1; fi
done
node --version
go version
cargo --version
python3 --version
kubectl version --client -o json | jq -r '.clientVersion.gitVersion'
helm version --short
if [[ -n ${LAB_CONFIG:-} ]]; then
  source scripts/lab-context.sh
  lab_identify
  lab_kubectl get nodes -o json | jq -e '
    .items | length==3 and all(.[];
      .status.nodeInfo.architecture=="amd64" and (.spec.unschedulable!=true)
      and any(.status.conditions[]; .type=="Ready" and .status=="True"))' >/dev/null
  lab_kubectl get storageclass
  lab_kubectl get nodes -o custom-columns='NODE:.metadata.name,CPU:.status.allocatable.cpu,RAM:.status.allocatable.memory,ARCH:.status.nodeInfo.architecture'
fi
exit "$fail"
