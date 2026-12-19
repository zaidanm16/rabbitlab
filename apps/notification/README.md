# Notification

Fastify + TypeScript. Sink lokal dan status job berada pada transaksi yang sama. Unik per order, channel dan kind.

- [Entrypoint/handler](../node/src/notification.ts), [migrasi](migrations/), [Dockerfile multi-stage](../node/Dockerfile) dan [manifest workload](../../platform/lke/apps/workloads.yaml).
- Konfigurasi. ROLE=notification-worker atau notification-api; DATABASE_URL; AMQP_URL; AMQP_PUBLISH_URL.
- Penyimpanan. delivery_jobs, test_inbox dan inbox/outbox.
- Routing. order.completed.v1/order.cancelled.v1 → notification.delayed.v1/notification.delivered.v1.
- Contoh kegagalan. Job pending dicoba lagi saat DB pulih. Provider email dunia nyata tidak dipanggil..
- Tes. [Kontrak atau unit](../node/src/event.test.ts), [integrasi SQL dan RabbitMQ](../../tests/integration.py), [tes delivery](../../tests/delivery.py). Jalankan **task verify** dan **task test** dari root.
- Operasi. HTTP roles menyediakan /healthz dan /readyz. Readiness menguji skema DB. Collector mengambil /metrics pada port 9090 bila METRICS_PORT diisi. Pantau umur outbox, retry, dan pool. Log memakai order_id, event_id, type dan traceparent bila tersedia.
- Contoh log ilustrasi. message=event committed, order_id=UUID pesanan, event_id=UUID event. Gunakan [bab diagnosis](../../docs/runbooks/07-operasional.md) untuk channel, DB atau trace.

Di psql, isi variabel id dari UUID hasil respons order dan jalankan query berikut dengan role baca yang disetujui.

~~~sql
SELECT kind,status,due_at FROM delivery_jobs WHERE order_id=:'id';
~~~
