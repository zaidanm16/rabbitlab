#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lab-context.sh
lab_mutation
: "${LAB_REPO:?URL HTTPS repo GitHub berakhiran .git}"
: "${LAB_REVISION:?Commit SHA yang ditinjau}"
phase=${1:?Fase project/access/state/topology/migrations/apps/edge}
args=(--repo "$LAB_REPO" --revision "$LAB_REVISION")
case "$phase" in
  project|access|state|topology|edge) ;;
  migrations|apps) args+=(--images "${LAB_IMAGES:?File digest hasil promosi}") ;;
  *) exit 2 ;;
esac
python3 scripts/gitops.py "$phase" "${args[@]}" |
  lab_kubectl apply --server-side --field-manager=rabbitlab-gitops -f -
[[ $phase != project ]] || exit 0
application="rabbitlab-$phase"
lab_kubectl -n argocd patch "application/$application" --type merge -p "$(
  jq -n --arg rev "$LAB_REVISION" '{operation:{sync:{revision:$rev,prune:false},initiatedBy:{username:"rabbitlab-operator"}}}')"
for ((poll=0;poll<120;poll++)); do
  status=$(lab_kubectl -n argocd get "application/$application" -o json)
  if jq -e --arg rev "$LAB_REVISION" '.status.operationState.phase=="Succeeded" and .status.operationState.syncResult.revision==$rev' <<<"$status" >/dev/null; then
    break
  fi
  if jq -e --arg rev "$LAB_REVISION" '(.status.operationState.phase=="Failed" or .status.operationState.phase=="Error") and .status.operationState.operation.sync.revision==$rev' <<<"$status" >/dev/null; then
    jq -r '.status.operationState.message' <<<"$status" >&2
    exit 1
  fi
  sleep 3
done
[[ $poll -lt 120 ]]
case "$phase" in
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
