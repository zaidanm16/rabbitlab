#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lab-context.sh
dry=0
raw=()
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry=1 ;;
    -*) printf 'Opsi tidak dikenal: %s\n' "$arg" >&2; exit 2 ;;
    *) raw+=("$arg") ;;
  esac
done
if ((dry)); then lab_identify; else lab_mutation; fi
: "${LAB_REVISION:?Commit SHA yang ditinjau}"
phase=${raw[0]:?Fase project/access/state/topology/migrations/apps/edge}
case "$phase" in project|access|state|topology|migrations|apps|edge) ;; *) exit 2 ;; esac
if [[ "$phase" == project ]]; then application=rabbitlab-root; else application="rabbitlab-$phase"; fi
if ((dry)); then
  printf 'DRY-RUN deploy fase %s (tidak mengubah cluster)\n' "$phase"
  printf '  application: argocd/%s (definisi dan digest image dari Git)\n' "$application"
  if [[ "$phase" == project ]]; then
    printf '  tindakan: patch sync revision %s pada %s lalu periksa AppProject rabbitlab\n' "$LAB_REVISION" "$application"
  else
    printf '  tindakan: patch sync revision %s pada %s lalu tunggu gerbang readiness fase %s\n' "$LAB_REVISION" "$application" "$phase"
  fi
  exit 0
fi
if ! lab_kubectl -n argocd get "application/$application" >/dev/null 2>&1; then
  printf 'Application %s belum ada. Terapkan gitops/bootstrap.yaml sekali lalu tunggu rabbitlab-root Synced.\n' "$application" >&2
  exit 1
fi
lab_kubectl -n argocd patch "application/$application" --type merge -p "$(
  jq -n --arg rev "$LAB_REVISION" '{operation:{sync:{revision:$rev,prune:false},initiatedBy:{username:"rabbitlab-operator"}}}')"
for ((poll=0;poll<120;poll++)); do
  appstatus=$(lab_kubectl -n argocd get "application/$application" -o json)
  if jq -e --arg rev "$LAB_REVISION" '.status.operationState.phase=="Succeeded" and .status.operationState.syncResult.revision==$rev' <<<"$appstatus" >/dev/null; then
    break
  fi
  if jq -e --arg rev "$LAB_REVISION" '(.status.operationState.phase=="Failed" or .status.operationState.phase=="Error") and .status.operationState.operation.sync.revision==$rev' <<<"$appstatus" >/dev/null; then
    jq -r '.status.operationState.message' <<<"$appstatus" >&2
    exit 1
  fi
  sleep 3
done
[[ $poll -lt 120 ]]
case "$phase" in
  project) lab_kubectl -n argocd get appproject rabbitlab ;;
  access)
    while IFS= read -r resource; do
      lab_kubectl -n rabbitlab wait --for='jsonpath={.status.conditions[?(@.type=="SecretSynced")].status}=True' "$resource" --timeout=180s
    done < <(lab_kubectl -n rabbitlab get vaultstaticsecret -o name)
    ;;
  state)
    lab_kubectl -n rabbitlab wait --for=condition=AllReplicasReady rabbitmqcluster/broker --timeout=420s
    lab_kubectl -n rabbitlab wait --for=condition=Ready cluster/postgres --timeout=420s
    lab_kubectl -n rabbitlab get database
    ;;
  topology)
    for kind in vhost user permission topicpermission exchange queue binding policy; do
      lab_kubectl -n rabbitlab wait --all --for=condition=Ready "$kind.rabbitmq.com" --timeout=240s
    done
    ;;
  migrations) lab_kubectl -n rabbitlab wait --all --for=condition=Complete job --timeout=420s ;;
  apps) lab_kubectl -n rabbitlab wait --all --for=condition=Available deployment --timeout=300s ;;
  edge)
    lab_kubectl -n rabbitlab wait --for=condition=Programmed gateway/rabbitlab --timeout=240s
    lab_kubectl -n rabbitlab get httproute rabbitlab -o json | jq -e '.status.parents | any(.conditions | any(.type=="Accepted" and .status=="True"))'
    ;;
esac
