# Inventory

Go + chi. Context dibatasi, reservasi mengunci SKU terurut dan payment facts memakai lock agregat sebelum update.

- [Entrypoint/handler](../go/internal/commerce/inventory.go), [migrasi](migrations/), [Dockerfile multi-stage](../go/Dockerfile) dan [manifest workload](../../platform/lke/apps/workloads.yaml).
- Konfigurasi. ROLE=inventory; DATABASE_URL; AMQP_URL; AMQP_PUBLISH_URL; EVENT_SCHEMA.
- Penyimpanan. stock, reservations, stock_ledger, payment_facts dan inventory_conflicts.
- Routing. order.created.v1 serta payment outcome → inventory.reserved.v1/rejected.v1/committed.v1/released.v1.
- Contoh kegagalan. Stok kurang menghasilkan event bisnis inventory.rejected.v1. DB lock timeout memakai retry per subscription..
- Tes. [Kontrak atau unit](../go/internal/messaging/event_test.go), [integrasi SQL dan RabbitMQ](../../tests/integration.py), [tes delivery](../../tests/delivery.py). Jalankan **task verify** dan **task test** dari root.
- Operasi. HTTP roles menyediakan /healthz dan /readyz. Readiness menguji skema DB. Collector mengambil /metrics pada port 9090 bila METRICS_PORT diisi. Pantau umur outbox, retry, dan pool. Log memakai order_id, event_id, type dan traceparent bila tersedia.
- Contoh log ilustrasi. message=event committed, order_id=UUID pesanan, event_id=UUID event. Gunakan [bab diagnosis](../../docs/runbooks/07-operasional.md) untuk channel, DB atau trace.

Di psql, isi variabel id dari UUID hasil respons order dan jalankan query berikut dengan role baca yang disetujui.

~~~sql
SELECT sku,delta_on_hand,delta_reserved,operation FROM stock_ledger WHERE order_id=:'id';
~~~
