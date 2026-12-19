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
operation=${raw[0]:?backup atau restore}
directory=${raw[1]:?Direktori backup privat di luar checkout}
case "$directory" in /*) ;; *) printf 'Gunakan path absolut.\n' >&2; exit 2;; esac
umask 077
services=(order inventory payment provider notification audit)
case "$operation" in
  backup)
    if ((dry)); then
      printf 'DRY-RUN backup ke %s\n' "$directory"
      for service in "${services[@]}"; do printf '  pg_dump database %s\n' "$service"; done
      printf '  rabbitmqctl export_definitions\n'
      if [[ ${LAB_BACKUP_VAULT:-0} == 1 ]]; then printf '  vault operator raft snapshot save vault.snap\n'; fi
      printf '  tulis source.uid dan SHA256SUMS\n'
      exit 0
    fi
    install -d -m 700 "$directory"
    k=(lab_kubectl -n rabbitlab)
    primary=$("${k[@]}" get cluster postgres -o jsonpath='{.status.currentPrimary}')
    [[ "$primary" =~ ^postgres-[0-9]+$ ]]
    printf '%s\n' "$LAB_SYSTEM_UID" > "$directory/source.uid"
    for service in "${services[@]}"; do
      "${k[@]}" exec "$primary" -c postgres -- pg_dump -U postgres -d "$service" -Fc --no-owner > "$directory/$service.dump.partial"
      pg_restore -l "$directory/$service.dump.partial" >/dev/null
      mv "$directory/$service.dump.partial" "$directory/$service.dump"
    done
    "${k[@]}" exec broker-server-0 -- rabbitmqctl export_definitions /tmp/rabbitlab-definitions.json >/dev/null
    "${k[@]}" exec broker-server-0 -- cat /tmp/rabbitlab-definitions.json > "$directory/rabbit-definitions.json"
    jq -e '.queues and .bindings' "$directory/rabbit-definitions.json" >/dev/null
    if [[ ${LAB_BACKUP_VAULT:-0} == 1 ]]; then
      vault operator raft snapshot save "$directory/vault.snap"
    fi
    (cd "$directory" && sha256sum -- *.dump rabbit-definitions.json source.uid > SHA256SUMS)
    ;;
  restore)
    if ((dry)); then lab_identify; else lab_mutation; fi
    source_uid=$(cat "$directory/source.uid")
    [[ -n "$source_uid" && "$source_uid" != "$LAB_SYSTEM_UID" ]]
    : "${LAB_NAMESPACE_UID:?Set UID namespace restore yang terisolasi}"
    [[ ${RABBITLAB_RESTORE_ISOLATED:-} == "$LAB_SYSTEM_UID:$LAB_NAMESPACE_UID" ]]
    (cd "$directory" && sha256sum -c SHA256SUMS)
    test "$(lab_kubectl -n rabbitlab get deployment -o json | jq '.items|length')" -eq 0
    primary=$(lab_kubectl -n rabbitlab get cluster postgres -o jsonpath='{.status.currentPrimary}')
    [[ "$primary" =~ ^postgres-[0-9]+$ ]]
    if ((dry)); then
      printf 'DRY-RUN restore ke cluster %s namespace %s\n' "$LAB_CLUSTER_ID" "$LAB_NAMESPACE_UID"
    fi
    for service in "${services[@]}"; do
      runtime="$service"_migration
      tables=$(lab_kubectl -n rabbitlab exec "$primary" -c postgres -- psql -XAt -U postgres -d "$service" -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'")
      if [[ "$tables" != 0 ]]; then printf 'Database restore harus kosong %s\n' "$service" >&2; exit 1; fi
      if ((dry)); then
        printf '  pg_restore database %s <- %s\n' "$service" "$directory/$service.dump"
      else
        lab_kubectl -n rabbitlab exec -i "$primary" -c postgres -- pg_restore -U postgres -d "$service"         --no-owner --no-privileges --role="$runtime" --single-transaction --exit-on-error < "$directory/$service.dump"
      fi
    done
    if ((dry)); then
      printf '%s\n' 'DRY-RUN selesai; tidak ada database yang diubah.'
    else
      printf '%s\n' 'Restore PostgreSQL selesai. Rekonsiliasi semua order nonterminal dan provider sebelum membuka consumer.'
    fi
    ;;
  *) exit 2 ;;
esac
