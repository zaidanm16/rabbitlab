# Order

Fastify + TypeScript. POST dan outbox memakai satu transaksi. Proyeksi berbasis fakta supaya event yang tiba terbalik tidak hilang.

- [Entrypoint/handler](../node/src/order.ts), [migrasi](migrations/), [Dockerfile multi-stage](../node/Dockerfile) dan [manifest workload](../../platform/lke/apps/workloads.yaml).
- Konfigurasi. ROLE=order-api, order-worker atau order-relay; DATABASE_URL; PUBLIC_ORIGIN; SESSION_SECRET; INVENTORY_URL; NOTIFICATION_URL.
- Penyimpanan. orders, order_lines, order_facts, order_conflicts dan inbox/outbox.
- Routing. order.created.v1; inventory, payment dan notification facts; order.completed.v1 atau order.cancelled.v1.
- Contoh kegagalan. HTTP 409 IDEMPOTENCY_CONFLICT untuk key sama dengan payload berbeda..
- Tes. [Kontrak atau unit](../node/src/domain.test.ts), [integrasi SQL dan RabbitMQ](../../tests/integration.py), [tes delivery](../../tests/delivery.py). Jalankan **task verify** dan **task test** dari root.
- Operasi. HTTP roles menyediakan /healthz dan /readyz. Readiness menguji skema DB. Collector mengambil /metrics pada port 9090 bila METRICS_PORT diisi. Pantau umur outbox, retry, dan pool. Log memakai order_id, event_id, type dan traceparent bila tersedia.
- Contoh log ilustrasi. message=event committed, order_id=UUID pesanan, event_id=UUID event. Gunakan [bab diagnosis](../../docs/runbooks/07-operasional.md) untuk channel, DB atau trace.

Di psql, isi variabel id dari UUID hasil respons order dan jalankan query berikut dengan role baca yang disetujui.

~~~sql
SELECT status,total,notification FROM orders WHERE id=:'id';
~~~
