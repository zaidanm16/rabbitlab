# Arsitektur RabbitLab

~~~mermaid
flowchart LR
 W[Browser via 127.0.0.1:18443] -->|HTTPS 443| G[NGF edge HTTPS + mesh HTTP 80]
 G -->|/| UI[React]
 G -->|/api| K[Kong DB-less]
 K -->|/api/v1 via mesh| G
 G -->|/api/v1 via mesh| O[Order API]
 O -->|/internal/stock, /internal/inbox via mesh| G
 G -->|/internal/stock| I[Inventory Go]
 G -->|/internal/inbox| N[Notification Fastify]
 P -->|/internal/charges via mesh| G
 G -->|/internal/charges| S[HTTP simulator]
 O --> OD[(Order DB)]
 OD --> R[Order relay]
 R --> M[RabbitMQ commerce.events]
 M --> OQ[Order status worker]
 OQ --> OD
 M --> I
 M --> P[Payment Rust]
 M --> N
 M --> A[Audit Go]
 I --> ID[(Inventory DB)]
 P --> PD[(Payment DB)]
 S --> SD[(Provider DB)]
 N --> ND[(Notification DB)]
 A --> AD[(Audit DB)]
~~~

Gateway `rabbitlab` (NGF) punya dua listener: `https` port 443 untuk `lab.jai-dev.work` (edge north-south: `/api` ke Kong, `/` ke React, sertifikat Let's Encrypt DNS-01 via Porkbun) dan `mesh` HTTP port 80 untuk komunikasi antar-service. HTTPRoute `rabbitlab-mesh` memetakan `/api/v1` ke Order API, `/internal/stock` ke Inventory, `/internal/inbox` ke Notification API, dan `/internal/charges` ke Provider; Order API, Payment, dan Kong memakai base URL `http://rabbitlab-nginx.rabbitlab.svc:80`. NetworkPolicy membatasi pemanggil hanya ke data plane NGF dan NGF hanya ke backend terkait. AMQP, PostgreSQL, dan Redis tetap koneksi langsung karena NGF adalah gateway HTTP L7, bukan sidecar mesh; listener mesh berupa HTTP polos di dalam cluster (tanpa mTLS).

## Alur utama

~~~mermaid
sequenceDiagram
 Browser->>Order: POST dengan Idempotency-Key
 Order->>OrderDB: Order + line + fakta + outbox dalam satu commit
 Order-->>Browser: 202 + Location
 Order->>Inventory: order.created.v1
 alt Stok cukup
  Inventory->>Payment: inventory.reserved.v1
  alt Pembayaran sukses
   Payment->>Inventory: payment.captured.v1
   Payment->>Order: payment.captured.v1
   Inventory->>Order: inventory.committed.v1
   Order->>Notification: order.completed.v1
  else Pembayaran ditolak
   Payment->>Inventory: payment.declined.v1
   Payment->>Order: payment.declined.v1
   Inventory->>Order: inventory.released.v1
   Order->>Notification: order.cancelled.v1
  end
 else Stok kurang
  Inventory->>Order: inventory.rejected.v1
  Order->>Notification: order.cancelled.v1
 end
 Notification->>Order: notification.delivered.v1
~~~

| State awal | Input | Guard dan perubahan SQL | Event keluar | Kunci bisnis | State akhir |
|---|---|---|---|---|---|
| Belum ada | POST | Simpan identitas, hash item terurut, harga katalog, mode dan line | order.created.v1 | owner + header | RECEIVED |
| Stok tersedia | created | Lock baris SKU urut, validasi seluruh item, tambah reserved dan ledger | inventory.reserved.v1 | order + SKU + operasi | RESERVED |
| Stok kurang | created | Simpan REJECTED tanpa perubahan stok | inventory.rejected.v1 | order | REJECTED |
| Belum ada intent | reserved | Simpan intent unik sebelum HTTP | Setelah rekonsiliasi | reference = order UUID | PENDING |
| RESERVED | captured | Kurangi on_hand dan reserved sekali | inventory.committed.v1 | order + SKU + operasi | COMMITTED |
| RESERVED | declined | Kurangi reserved sekali | inventory.released.v1 | order + SKU + operasi | RELEASED |
| Nonterminal | rejected | Fakta penolakan tanpa fakta pembayaran yang berlawanan | order.cancelled.v1 | order + jenis fakta | CANCELLED |
| Nonterminal | captured + committed | Kedua fakta ada tanpa konflik, terminal dan outbox dalam satu commit | order.completed.v1 | order + jenis fakta | COMPLETED |
| Nonterminal | declined | Simpan fakta. Tunggu pelepasan | Jika kedua fakta lengkap | order + jenis fakta | COMPENSATING |
| COMPENSATING | released + declined | Kedua fakta ada | order.cancelled.v1 | order + jenis fakta | CANCELLED |
| Belum ada delivery | Terminal Order | Job dan inbox transport atomik. Sink lokal dan outbox atomik | notification.delivered.v1 | order + channel + kind | DELIVERED |

**available = on_hand - reserved**. Dari 10 unit, reservasi 2 menghasilkan 10 fisik, 2 terpesan dan 8 tersedia. Commit menghasilkan 8 fisik, 0 terpesan. Release menghasilkan 10 fisik, 0 terpesan. Audit hanya menyimpan metadata dan korelasi. SMTP eksternal dapat mengirim dua kali jika responsnya hilang dan provider tidak memberi idempotensi.

## Jalur pemulihan

~~~mermaid
sequenceDiagram
 Payment->>PaymentDB: Simpan intent dan reference
 Payment->>Provider: GET reference
 Provider-->>Payment: 404
 Payment->>Provider: POST reference yang sama
 Provider->>ProviderDB: Commit
 Provider--xPayment: Respons putus
 Payment->>Order: payment.uncertain.v1
 Payment->>Provider: GET reference setelah jeda
 Provider-->>Payment: Capture tersimpan
 Payment->>Inventory: payment.captured.v1
 Inventory->>Order: inventory.committed.v1 tiba dulu
 Payment->>Order: payment.captured.v1 tiba belakangan
 Order->>Notification: order.completed.v1 sekali
~~~

| Kondisi | Penyimpanan | Tindakan | Batas |
|---|---|---|---|
| Hasil provider tidak pasti | Intent REVIEW dan waktu due | GET referensi yang sama sebelum POST bila 404 | Setelah 10 menit berhenti POST, eskalasi dan GET tiap 60 detik |
| Release atau commit tiba sebelum fakta pembayaran | Order menyimpan fakta unik dan mengevaluasi kombinasinya | Update terminal setelah prasyarat lengkap | Fakta konflik masuk order_conflicts |
| Pembayaran tiba sebelum reservasi | Inventory menyimpan payment_facts dan mengunci agregat | Terapkan setelah reservasi terbentuk | Hasil berlawanan masuk inventory_conflicts |
| Proses mati sesudah SQL commit | Inbox sudah tercatat | Redelivery ACK tanpa efek ulang | Inbox dipertahankan selama replay masih mungkin |
| Relay mati setelah confirm | Outbox tetap pending sampai lease kedaluwarsa | Publish ulang ID event yang sama | Subscriber dedup |
| Pengiriman gagal sementara | retry_handoff + outbox atomik | Retry terarah 5/30/120 detik, lalu DLQ | SQL handoff gagal menutup channel dan reconnect berjeda |
| Payload rusak atau beda versi | NACK tanpa requeue | Broker DLX terarah ke DLQ | Koreksi buat event baru dan catat causation |
| Pembayaran terlambat setelah eskalasi | Provider result immutable | GET dapat menyelesaikan order yang sama | Pelepasan dan refund membutuhkan keputusan operator |

## Topologi dan izin

| Publisher | Exchange / routing | Queue / owner | Efek |
|---|---|---|---|
| Order | commerce.events / order.created.v1 | commerce.inventory.v1 | Reservasi |
| Inventory | commerce.events / inventory.reserved.v1 | commerce.payment.v1, commerce.order.v1 | Intent dan fakta stok |
| Inventory | commerce.events / inventory.rejected.v1, inventory.committed.v1, inventory.released.v1 | commerce.order.v1 | Fakta stok |
| Payment | commerce.events / payment.captured.v1, payment.declined.v1 | commerce.inventory.v1, commerce.order.v1 | Finalisasi atau release |
| Payment | commerce.events / payment.uncertain.v1 | commerce.order.v1 | Tunda keputusan |
| Order | commerce.events / order.completed.v1, order.cancelled.v1 | commerce.notification.v1 | Delivery job |
| Notification | commerce.events / notification.delayed.v1, notification.delivered.v1 | commerce.order.v1 | Proyeksi notifikasi |
| Semua publisher bisnis | commerce.events / # | commerce.audit.v1 | Metadata append-only |
| Publisher per subscriber | commerce.<subscriber>.control / retry.5, retry.30, retry.120, dead | Retry queue masing-masing atau DLQ | Handoff terarah |
| Broker DLX | commerce.<subscriber>.control / deliver | commerce.<subscriber>.v1 | Kembali ke subscriber asal |

Publisher memperoleh write pada exchange terkait. TopicPermission membatasi prefix publisher. Consumer hanya read pada queue sendiri. KEDA diberi configure/read satu nama queue untuk passive declare. Periksa izin aktual karena declare aktif untuk queue yang sama juga dapat memakai configure. Contoh jalur yang harus ditolak di LKE adalah Inventory consumer membaca queue Order dan Notification publisher menerbitkan payment.captured.v1. Profil lokal memakai akun broker disposable bersama untuk tes routing.

CloudEvents terstruktur menggunakan type sebagai routing bisnis, message_id=id, correlation_id=subject dan header W3C serta causation opsional. Batas aplikasi 64 KiB, broker 128 KiB. ID event tetap saat retry. Penambahan field opsional diuji lintas bahasa. Type atau semantik tidak kompatibel memakai v2 dan binding baru. Return dan confirm hanya membuktikan minimal satu tujuan ditemukan. **task bindings** memeriksa tujuan satu per satu.

Audit sequence menunjukkan urutan masuk Audit. Causation menunjukkan hubungan kausal. Waktu producer dan consumed disimpan terpisah. Dedup dan primary key bisnis membatasi efek ganda. Delivery bersifat at-least-once.
