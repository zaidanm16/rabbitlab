#!/usr/bin/env bash
set -euo pipefail
: "${PGDATABASE:?}" "${PGUSER:?}"
case "$PGDATABASE" in order|inventory|payment|notification|audit) ;; *) exit 2;; esac
if [[ ${1:-} != --apply ]]; then
  psql -X --set ON_ERROR_STOP=1 -c "SELECT count(*) AS eligible FROM outbox WHERE sent_at < now() - interval '7 days'"
  exit
fi
[[ ${RABBITLAB_PRUNE_DATABASE:-} == "$PGDATABASE" ]]
psql -X --set ON_ERROR_STOP=1 <<'SQL'
BEGIN;
SET LOCAL lock_timeout = '2s';
WITH batch AS (
 SELECT id FROM outbox WHERE sent_at < now() - interval '7 days' ORDER BY sent_at LIMIT 1000 FOR UPDATE SKIP LOCKED
) DELETE FROM outbox USING batch WHERE outbox.id=batch.id;
COMMIT;
SQL
