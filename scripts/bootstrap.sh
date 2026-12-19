#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lab-context.sh
lab_mutation
render=.versions/rendered
phase=${1:?Pilih base, vault, controllers atau telemetry}
apply() { test -s "$render/$1.yaml"; lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f "$render/$1.yaml"; }
wait_crd() { lab_kubectl wait --timeout=180s --for=condition=Established "crd/$1"; }
deploy() { lab_kubectl -n "$1" rollout status "deployment/$2" --timeout=300s; }
namespaces() {
  for name in argocd cert-manager rabbitlab rabbitlab-vault cnpg-system rabbitmq-system vault-secrets-operator-system nginx-gateway keda observability; do
    lab_kubectl create namespace "$name" --dry-run=client -o yaml | lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f -
  done
}
case "$phase" in
  base)
    namespaces
    apply argo
    deploy argocd argo-argocd-server
    apply cert-manager
    wait_crd certificates.cert-manager.io
    deploy cert-manager cert-manager-webhook
    lab_kubectl -n cert-manager get endpointslice -l kubernetes.io/service-name=cert-manager-webhook -o json |
      jq -e 'any(.items[].endpoints[]?; .conditions.ready == true)' >/dev/null
    ;;
  vault)
    lab_kubectl apply --dry-run=server -k platform/lke/certificates
    lab_kubectl apply --server-side --field-manager=rabbitlab-platform -k platform/lke/certificates
    lab_kubectl -n rabbitlab-vault wait certificate/vault --for=condition=Ready --timeout=180s
    apply vault
    lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f platform/policies/runtime.yaml
    lab_kubectl -n rabbitlab-vault wait --for=condition=PodScheduled pod/vault-0 pod/vault-1 pod/vault-2 --timeout=300s
    ;;
  controllers)
    apply gateway-api
    wait_crd gateways.gateway.networking.k8s.io
    apply ngf
    wait_crd nginxproxies.gateway.nginx.org
    lab_kubectl -n nginx-gateway wait --for=condition=Available deployment --all --timeout=300s
    apply rabbitmq-cluster
    wait_crd rabbitmqclusters.rabbitmq.com
    deploy rabbitmq-system rabbitmq-cluster-operator
    apply rabbitmq-topology
    wait_crd queues.rabbitmq.com
    deploy rabbitmq-system messaging-topology-operator
    apply cnpg
    wait_crd clusters.postgresql.cnpg.io
    wait_crd databases.postgresql.cnpg.io
    lab_kubectl -n cnpg-system wait --for=condition=Available deployment --all --timeout=300s
    apply keda
    wait_crd scaledobjects.keda.sh
    lab_kubectl -n keda wait --for=condition=Available deployment --all --timeout=300s
    apply vso
    wait_crd vaultstaticsecrets.secrets.hashicorp.com
    lab_kubectl -n vault-secrets-operator-system wait --for=condition=Available deployment --all --timeout=300s
    ;;
  telemetry)
    lab_kubectl -n observability create configmap rabbitlab-alloy --from-file=config.alloy=observability/alloy.alloy --dry-run=client -o yaml |
      lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f -
    lab_kubectl -n observability create configmap rabbitlab-dashboard --from-file=rabbitlab.json=observability/dashboard.json --dry-run=client -o yaml |
      lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f -
    for package in victoria-metrics victoria-logs tempo alloy kube-state-metrics alerts grafana; do apply "$package"; done
    lab_kubectl -n observability wait --for=condition=Available deployment --all --timeout=300s
    ;;
  *) printf 'Fase tidak dikenal %s\n' "$phase" >&2; exit 2 ;;
esac
