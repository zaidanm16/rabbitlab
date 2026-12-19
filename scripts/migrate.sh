#!/usr/bin/env bash
set -euo pipefail
service=${1:?Isi nama service}
case "$service" in order|notification|inventory|audit|payment|provider) ;; *) exit 2;; esac
: "${PGDATABASE:?}" "${PGUSER:?}"
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
for migration in "$root/apps/$service/migrations/"*.sql; do
  version=$(basename "$migration" .sql)
  [[ "$version" =~ ^[0-9]{3}_[a-z_]+$ ]]
  {
    cat <<'SQL'
BEGIN;
SELECT pg_advisory_xact_lock(48150624);
CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT clock_timestamp());
SELECT NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version=:'version') AS pending \gset
\if :pending
SQL
    cat "$migration"
    cat <<'SQL'
INSERT INTO schema_migrations(version) VALUES(:'version');
\endif
COMMIT;
SQL
  } | psql -Xq --set ON_ERROR_STOP=1 --set "version=$version"
done
if [[ $service == inventory ]]; then
  python3 - "$root/contracts/catalog.json" <<'PY' | psql -Xq --set ON_ERROR_STOP=1
import json, re, sys
for item in json.load(open(sys.argv[1])):
    assert re.fullmatch("[A-Z0-9-]{1,32}",item["sku"])
    print(f"INSERT INTO stock(sku,on_hand) VALUES ('{item['sku']}',{int(item['initialStock'])}) ON CONFLICT DO NOTHING;")
PY
fi
if [[ -n ${RUNTIME_ROLE:-} ]]; then
  psql -Xq --set ON_ERROR_STOP=1 --set "runtime=$RUNTIME_ROLE" --set "database=$PGDATABASE" <<'SQL'
BEGIN;
SELECT pg_advisory_xact_lock(48150624);
REVOKE CONNECT, TEMP ON DATABASE :"database" FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE :"database" TO :"runtime";
GRANT USAGE ON SCHEMA public TO :"runtime";
SELECT current_database() = 'audit' AS audit_db \gset
\if :audit_db
GRANT SELECT, INSERT ON TABLE inbox,retry_handoff TO :"runtime";
GRANT SELECT, INSERT, UPDATE ON TABLE outbox TO :"runtime";
GRANT INSERT ON TABLE audit_events TO :"runtime";
GRANT USAGE ON SEQUENCE audit_events_sequence_seq TO :"runtime";
GRANT CONNECT ON DATABASE :"database" TO audit_read;
GRANT USAGE ON SCHEMA public TO audit_read;
GRANT SELECT ON TABLE audit_events TO audit_read;
\else
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO :"runtime";
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO :"runtime";
REVOKE ALL ON TABLE schema_migrations FROM :"runtime";
\endif
COMMIT;
SQL
fi
