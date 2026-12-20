#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lab-context.sh
dry=0
args=()
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry=1 ;;
    -*) printf 'Opsi tidak dikenal: %s\n' "$arg" >&2; exit 2 ;;
    *) args+=("$arg") ;;
  esac
done
set -- "${args[@]}"
if ((dry)); then lab_identify; else lab_mutation; fi
render=.versions/rendered
phase=${1:?Pilih base, vault, controllers atau telemetry}
if ((dry)); then printf 'DRY-RUN bootstrap fase %s (tidak mengubah cluster)\n' "$phase"; fi

preview() {
  printf '  apply %s\n' "$1"
  if out=$(lab_kubectl apply --dry-run=client --output=name -f "$1" 2>/dev/null); then
    printf '%s\n' "$out" | sed 's/^/    /'
  else
    printf '    (rincian objek butuh CRD terkait; file akan di-apply)\n'
  fi
}
delete_manifest_jobs() {
  local list
  list=$(python3 - "$1" <<'PY'
import re, sys
kind = name = namespace = None
in_metadata = False
out = []
def flush():
    if kind == 'Job' and name:
        out.append((namespace or 'default', name))
for line in open(sys.argv[1]):
    if re.match(r'^---\s*$', line):
        flush(); kind = name = namespace = None; in_metadata = False; continue
    m = re.match(r'^kind:\s*(\S+)', line)
    if m and not in_metadata: kind = m.group(1)
    if re.match(r'^metadata:\s*$', line):
        in_metadata = True; continue
    if in_metadata:
        if re.match(r'^\S', line): in_metadata = False
        else:
            m = re.match(r'^  name:\s*(\S+)', line)
            if m and not name: name = m.group(1)
            m = re.match(r'^  namespace:\s*(\S+)', line)
            if m and not namespace: namespace = m.group(1)
flush()
for ns, n in out: print(ns, n)
PY
)
  local ns name
  while read -r ns name; do
    [[ -n "$ns" && -n "$name" ]] || continue
    lab_kubectl -n "$ns" delete job "$name" --ignore-not-found >/dev/null
  done <<<"$list"
}
apply_file() {
  if ((dry)); then preview "$1"; else delete_manifest_jobs "$1"; lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f "$1"; fi
}
apply() {
  test -s "$render/$1.yaml"
  apply_file "$render/$1.yaml"
}
apply_crds() {
  local file="$1" tmp
  tmp=$(mktemp)
  awk 'BEGIN{RS="\n---\n"} /\nkind: CustomResourceDefinition\n/{print $0 "\n---"}' "$file" > "$tmp"
  test -s "$tmp"
  if ((dry)); then
    printf '  apply CRDs dari %s\n' "$file"
    if out=$(lab_kubectl apply --dry-run=client --output=name -f "$tmp" 2>/dev/null); then
      printf '%s\n' "$out" | sed 's/^/    /'
    fi
  else
    lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f "$tmp"
  fi
  rm -f "$tmp"
}
apply_k() {
  if ((dry)); then
    printf '  apply -k %s\n' "$1"
    if out=$(lab_kubectl apply --dry-run=client --output=name -k "$1" 2>/dev/null); then
      printf '%s\n' "$out" | sed 's/^/    /'
    else
      printf '    (rincian objek butuh CRD terkait; file akan di-apply)\n'
    fi
  else
    lab_kubectl apply --server-side --field-manager=rabbitlab-platform -k "$1"
  fi
}
wait_crd() {
  if ((dry)); then printf '  wait crd/%s Established\n' "$1"; else lab_kubectl wait --timeout=180s --for=condition=Established "crd/$1"; fi
}
deploy() {
  if ((dry)); then printf '  wait deployment/%s di %s Available\n' "$2" "$1"; else lab_kubectl -n "$1" rollout status "deployment/$2" --timeout=300s; fi
}
wait_all() {
  if ((dry)); then printf '  wait deployment --all di %s Available\n' "$1"; else lab_kubectl -n "$1" wait --for=condition=Available deployment --all --timeout=300s; fi
}
namespaces() {
  local name
  for name in argocd cert-manager rabbitlab rabbitlab-vault cnpg-system rabbitmq-system vault-secrets-operator-system nginx-gateway keda observability; do
    if ((dry)); then
      printf '  namespace/%s (pod-security enforce=baseline audit/warn=restricted)\n' "$name"
    else
      lab_kubectl create namespace "$name" --dry-run=client -o yaml | lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f -
      lab_kubectl label namespace "$name" pod-security.kubernetes.io/enforce=baseline pod-security.kubernetes.io/audit=restricted pod-security.kubernetes.io/warn=restricted --overwrite >/dev/null
    fi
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
    if ((dry)); then
      printf '  cek EndpointSlice cert-manager-webhook ready\n'
      apply porkbun-webhook
      deploy cert-manager porkbun-webhook-cert-manager-webhook-porkbun
    else
      lab_kubectl -n cert-manager get endpointslice -l kubernetes.io/service-name=cert-manager-webhook -o json |
        jq -e 'any(.items[].endpoints[]?; .conditions.ready == true)' >/dev/null
      apply porkbun-webhook
      deploy cert-manager porkbun-webhook-cert-manager-webhook-porkbun
    fi
    ;;
  vault)
    if ((dry)); then
      apply_k platform/lke/certificates
      printf '  wait certificate/vault Ready\n'
    else
      lab_kubectl apply --dry-run=server -k platform/lke/certificates
      lab_kubectl apply --server-side --field-manager=rabbitlab-platform -k platform/lke/certificates
      lab_kubectl -n rabbitlab-vault wait certificate/vault --for=condition=Ready --timeout=180s
    fi
    apply vault
    apply_file platform/policies/runtime.yaml
    apply_file platform/policies/platform-network.yaml
    if ((dry)); then
      printf '  wait pod/vault-0 vault-1 vault-2 PodScheduled\n'
    else
      lab_kubectl -n rabbitlab-vault wait --for=condition=PodScheduled pod/vault-0 pod/vault-1 pod/vault-2 --timeout=300s
    fi
    ;;
  controllers)
    apply gateway-api
    wait_crd gateways.gateway.networking.k8s.io
    apply_crds "$render/ngf.yaml"
    wait_crd nginxgateways.gateway.nginx.org
    wait_crd nginxproxies.gateway.nginx.org
    apply ngf
    wait_all nginx-gateway
    apply rabbitmq-cluster
    wait_crd rabbitmqclusters.rabbitmq.com
    deploy rabbitmq-system rabbitmq-cluster-operator
    apply rabbitmq-topology
    wait_crd queues.rabbitmq.com
    deploy rabbitmq-system messaging-topology-operator
    apply cnpg
    wait_crd clusters.postgresql.cnpg.io
    wait_crd databases.postgresql.cnpg.io
    wait_all cnpg-system
    apply keda
    wait_crd scaledobjects.keda.sh
    wait_all keda
    apply vso
    wait_crd vaultstaticsecrets.secrets.hashicorp.com
    wait_all vault-secrets-operator-system
    ;;
  telemetry)
    if ((dry)); then
      printf '  configmap/rabbitlab-alloy <- observability/alloy.alloy\n'
      printf '  configmap/rabbitlab-dashboard <- observability/dashboard.json, observability/observability.json\n'
    else
      lab_kubectl -n observability create configmap rabbitlab-alloy --from-file=config.alloy=observability/alloy.alloy --dry-run=client -o yaml |
        lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f -
      lab_kubectl -n observability create configmap rabbitlab-dashboard \
        --from-file=rabbitlab.json=observability/dashboard.json \
        --from-file=observability.json=observability/observability.json \
        --dry-run=client -o yaml |
        lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f -
    fi
    for package in victoria-metrics victoria-logs tempo alloy kube-state-metrics alerts grafana; do apply "$package"; done
    wait_all observability
    ;;
  *) printf 'Fase tidak dikenal %s\n' "$phase" >&2; exit 2 ;;
esac
