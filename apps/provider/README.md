# Provider

Rust + Axum. State simulator terpisah dari Payment. Reference sama tidak menghasilkan charge kedua. Data sintetis saja.

- [Entrypoint/handler](../payment/src/provider.rs), [migrasi](migrations/), [Dockerfile multi-stage](../payment/Dockerfile) dan [manifest workload](../../platform/lke/apps/workloads.yaml).
- Konfigurasi. ROLE=provider; DATABASE_URL.
- Penyimpanan. provider_results dengan primary key reference.
- Routing. HTTP internal. Payment memakai GET/POST /internal/charges/{reference}..
- Contoh kegagalan. HTTP 503 untuk mode unavailable, decline dibukukan sebagai outcome, drop commit lalu body putus, jumlah silang HTTP 409..
- Tes. [Kontrak atau unit](../../tests/integration.py), [integrasi SQL dan RabbitMQ](../../tests/integration.py), [tes delivery](../../tests/delivery.py). Jalankan **task verify** dan **task test** dari root.
- Operasi. HTTP roles menyediakan /healthz dan /readyz. Readiness menguji skema DB. Collector mengambil /metrics pada port 9090 bila METRICS_PORT diisi. Pantau umur outbox, retry, dan pool. Log memakai order_id, event_id, type dan traceparent bila tersedia.
- Contoh log ilustrasi. message=event committed, order_id=UUID pesanan, event_id=UUID event. Gunakan [bab diagnosis](../../docs/runbooks/07-operasional.md) untuk channel, DB atau trace.

Di psql, isi variabel id dari UUID hasil respons order dan jalankan query berikut dengan role baca yang disetujui.

~~~sql
SELECT reference,amount,status FROM provider_results WHERE reference=:'id';
~~~
