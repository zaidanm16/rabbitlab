# Audit

Go + chi. Go menyimpan metadata minimum. Reader punya role terpisah. Query punya deadline dan pagination 100 event.

- [Entrypoint/handler](../go/cmd/worker/main.go), [migrasi](migrations/), [Dockerfile multi-stage](../go/Dockerfile) dan [manifest workload](../../platform/lke/apps/workloads.yaml).
- Konfigurasi. ROLE=audit; DATABASE_URL untuk append; AUDIT_READ_DATABASE_URL untuk lookup; OPERATOR_TOKEN.
- Penyimpanan. audit_events dengan index order_id,sequence dan inbox/outbox.
- Routing. Audit membaca semua event bisnis. Control exchange dipakai hanya untuk retry terarah..
- Contoh kegagalan. HTTP 403 tanpa bearer operator. Cursor invalid 400..
- Tes. [Kontrak atau unit](../go/internal/messaging/event_test.go), [integrasi SQL dan RabbitMQ](../../tests/integration.py), [tes delivery](../../tests/delivery.py). Jalankan **task verify** dan **task test** dari root.
- Operasi. HTTP roles menyediakan /healthz dan /readyz. Readiness menguji skema DB. Collector mengambil /metrics pada port 9090 bila METRICS_PORT diisi. Pantau umur outbox, retry, dan pool. Log memakai order_id, event_id, type dan traceparent bila tersedia.
- Contoh log ilustrasi. message=event committed, order_id=UUID pesanan, event_id=UUID event. Gunakan [bab diagnosis](../../docs/runbooks/07-operasional.md) untuk channel, DB atau trace.

Di psql, isi variabel id dari UUID hasil respons order dan jalankan query berikut dengan role baca yang disetujui.

~~~sql
SELECT sequence,event_type,occurred_at,consumed_at,causation_id FROM audit_events WHERE order_id=:'id' ORDER BY sequence;
~~~
