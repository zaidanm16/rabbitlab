# Payment

Rust + Axum. Tokio menunggu HTTP di luar transaksi. Lease mencegah update stale, provider menahan duplikasi dengan reference unik.

- [Entrypoint/handler](src/reconcile.rs), [migrasi](migrations/), [Dockerfile multi-stage](Dockerfile) dan [manifest workload](../../platform/lke/apps/workloads.yaml).
- Konfigurasi. ROLE=payment; DATABASE_URL; AMQP_URL; AMQP_PUBLISH_URL; PROVIDER_URL; SSL_CERT_FILE.
- Penyimpanan. intents, outbox, inbox; index due_at pada intent nonterminal.
- Routing. inventory.reserved.v1 → payment.captured.v1/declined.v1/uncertain.v1.
- Contoh kegagalan. Timeout tidak menghapus reservasi. Setelah 10 menit eskalasi dan terus GET..
- Tes. [Kontrak atau unit](src/model.rs), [integrasi SQL dan RabbitMQ](../../tests/integration.py), [tes delivery](../../tests/delivery.py). Jalankan **task verify** dan **task test** dari root.
- Operasi. HTTP roles menyediakan /healthz dan /readyz. Readiness menguji skema DB. Collector mengambil /metrics pada port 9090 bila METRICS_PORT diisi. Pantau umur outbox, retry, dan pool. Log memakai order_id, event_id, type dan traceparent bila tersedia.
- Contoh log ilustrasi. message=event committed, order_id=UUID pesanan, event_id=UUID event. Gunakan [bab diagnosis](../../docs/runbooks/07-operasional.md) untuk channel, DB atau trace.

Di psql, isi variabel id dari UUID hasil respons order dan jalankan query berikut dengan role baca yang disetujui.

~~~sql
SELECT reference,amount,status,attempts,due_at FROM intents WHERE order_id=:'id';
~~~
