#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lab-context.sh
lab_identify
lab_kubectl -n rabbitlab get pod,pvc,gateway,httproute -o wide
lab_kubectl -n rabbitlab get svc -o json | jq -e '
    all(.items[]; .spec.type=="ClusterIP" and ((.spec.externalIPs // [])|length==0))'
lab_kubectl -n rabbitlab get gateway rabbitlab -o json | jq -e '
    any(.status.conditions[]?; .type=="Programmed" and .status=="True")'
lab_kubectl -n rabbitlab get httproute rabbitlab -o json | jq -e '
    any(.status.parents[]?;
      any(.conditions[]?; .type=="Accepted" and .status=="True") and
      any(.conditions[]?; .type=="ResolvedRefs" and .status=="True"))'
lab_kubectl -n rabbitlab get certificate rabbitlab-broker -o json | jq -e '
    any(.status.conditions[]?; .type=="Ready" and .status=="True")'
lab_kubectl -n rabbitlab get httproute rabbitlab-broker -o json | jq -e '
    any(.status.parents[]?;
      any(.conditions[]?; .type=="Accepted" and .status=="True") and
      any(.conditions[]?; .type=="ResolvedRefs" and .status=="True"))'
lab_kubectl -n rabbitlab get cluster postgres -o json | jq -e '.status.readyInstances == 3'
for pod in broker-server-0 broker-server-1 broker-server-2; do
  lab_kubectl -n rabbitlab exec "$pod" -- rabbitmqctl -q list_queues -p commerce --local name type members online policy --formatter=json
done | jq -se 'add | length==25 and all(.[]; .type=="quorum" and (.members|length)==3 and (.online|length)==3)' >/dev/null
lab_kubectl -n rabbitlab get vaultstaticsecret -o json | jq -e '
    (.items|length)>0 and all(.items[]; any(.status.conditions[]?; .type=="SecretSynced" and .status=="True"))'
lab_kubectl -n rabbitlab get deployment -o json | jq -e '
    (.items|length)>0 and all(.items[]; any(.status.conditions[]?; .type=="Available" and .status=="True"))'
lab_kubectl -n rabbitlab get scaledobject inventory -o json | jq -e '
    any(.status.conditions[]?; .type=="Ready" and .status=="True")'
lab_kubectl -n observability get deployment,statefulset
printf '%s\n' 'LKE health gates passed. Jalankan demo transaksi dan uji binding/ACL sebelum demo presenter.'
