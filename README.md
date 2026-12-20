# RabbitLab

**Lab RabbitMQ berbentuk toko periferal simulasi.** Buat pesanan dari storefront React, ikuti jejaknya dari HTTP `202 Accepted` hingga notifikasi di kotak uji, lalu ulangi dengan stok habis, pembayaran ditolak, atau respons provider terputus.

[Jalankan lokal](#jalankan-lokal) · [Arsitektur](#arsitektur) · [Platform pendukung](docs/platform.md) · [Pengujian](#pengujian) · [Deploy ke LKE](#deploy-ke-lke)

![Storefront RabbitLab dengan katalog periferal meja kerja](evidence/local/posters/cards-1440.png)

## Yang bisa dicoba

- **Saga pesanan.** Inventory mereservasi stok, Payment menghubungi provider simulasi, dan Order menunggu fakta pembayaran serta perubahan stok sebelum menyelesaikan pesanan.
- **Pengiriman at-least-once.** PostgreSQL menyimpan perubahan bisnis dan outbox dalam satu transaksi. Publisher confirm dan deduplikasi melalui inbox menjaga alur ketika pesan dikirim ulang.
- **Retry dan DLQ.** Pesan yang gagal sementara kembali ke subscriber asal setelah jeda 5, 30, dan 120 detik. Pesan yang kehabisan percobaan masuk dead-letter queue.
- **Rekonsiliasi pembayaran.** Saat hasil belum diketahui, Payment memeriksa provider dengan referensi pesanan yang sama. Skenario `drop` memperagakan respons yang terputus setelah provider menyimpan hasil.

## Jalankan lokal

Siapkan Docker yang sedang berjalan, Python 3, Bash, OpenSSL, dan klien PostgreSQL `psql`. CI memakai Node.js **26.13.1** dengan npm, Go **1.25.11**, dan Rust **1.96.0** dengan Cargo. Gunakan Task untuk menjalankan perintah yang tersedia di [Taskfile.yml](Taskfile.yml).

```bash
git clone https://github.com/zaidanm16/rabbitlab.git
cd rabbitlab
task local
```

Runner membangun aplikasi, menjalankan PostgreSQL dan satu broker RabbitMQ di Docker, lalu menyiapkan database dan katalog. Setelah terminal menampilkan `Local RabbitLab`, buka **http://127.0.0.1:54173**, masukkan produk ke keranjang, dan buat pesanan. Buka detail pesanan untuk melihat perubahan status dan jejak event.

Jalankan demo dari terminal kedua. Demo mengirim ulang checkout dengan `Idempotency-Key` yang sama, memeriksa konflik jika payload berubah, lalu menunggu status akhir.

```bash
task demo
```

Jalankan `python3 scripts/local.py serve` dan `python3 scripts/demo.py` jika Task belum terpasang. Tekan **Ctrl+C** pada terminal runner untuk menghentikan proses dan container lokal. Port terikat ke loopback dan data container dibuat ulang pada setiap sesi. [Demo lengkap dan skenario operator](docs/runbooks/06-pengujian.md#demo-1520-menit).

## Arsitektur

![Profil LKE RabbitLab, dari browser melalui NGINX Gateway Fabric ke aplikasi, dengan RabbitMQ untuk event dan PostgreSQL untuk state.](docs/diagrams/arsitektur-lke.svg)

| Komponen | Teknologi | Tanggung jawab |
| --- | --- | --- |
| [Store](apps/store/README.md) | React, Vite | Katalog, keranjang, checkout, dan riwayat pesanan |
| [Order](apps/order/README.md) · [Notification](apps/notification/README.md) | TypeScript, Fastify | Checkout idempoten, proyeksi status, dan pengiriman ke kotak uji |
| [Inventory](apps/inventory/README.md) · [Audit](apps/audit/README.md) | Go, chi | Reservasi dan ledger stok serta pencatatan metadata event |
| [Payment](apps/payment/README.md) · [Provider](apps/provider/README.md) | Rust, Axum | Intent dan rekonsiliasi pembayaran serta simulasi provider HTTP |
| [Kontrak](contracts/README.md) | OpenAPI, AsyncAPI, CloudEvents | Kontrak HTTP, envelope event, fixture, dan binding RabbitMQ |

Diagram memperlihatkan profil LKE. Runner lokal memakai Vite dan koneksi HTTP loopback. Baca alur saga, pemulihan pembayaran, dan matriks routing di [arsitektur RabbitLab](docs/architecture.md).

## Pengujian

| Perintah | Cakupan |
| --- | --- |
| `task test` | Integrasi checkout dan saga, delivery, serta restore lokal |
| `task test-chaos` | Crash setelah commit SQL atau publisher confirm, lalu pemulihan worker |
| `task test-retry` | Jeda retry Inventory 5, 30, dan 120 detik hingga pesanan selesai |
| `task test-ui` | Alur storefront di Chromium. Pasang browser Playwright terlebih dahulu. |
| `task preflight` dan `task verify` | Pemeriksaan toolchain, unit test, build, dan render manifest |

Lihat [runbook pengujian](docs/runbooks/06-pengujian.md) untuk prasyarat tiap skenario, [bukti lokal](evidence/local/README.md) untuk hasil dan screenshot, dan [status implementasi](docs/implementation-status.md) untuk skenario yang sudah dan belum dijalankan.

## Deploy ke LKE

Profil Linode Kubernetes Engine memakai Argo CD, CloudNativePG, RabbitMQ Cluster Operator, Vault Secrets Operator, KEDA, dan NGINX Gateway Fabric. Telemetry memakai Alloy, VictoriaMetrics, VictoriaLogs, Tempo, dan Grafana.

1. Siapkan toolchain dan cluster dengan [panduan persiapan](docs/runbooks/00-persiapan.md), lalu pilih [Cloud Manager](docs/runbooks/01-cloud-manager.md) atau [Terraform](docs/runbooks/02-terraform.md).
2. Ikuti [bootstrap platform](docs/runbooks/03-platform.md), [fase data](docs/runbooks/04-data.md), dan [deploy aplikasi](docs/runbooks/05-aplikasi.md).
3. Gunakan [panduan GitOps](gitops/README.md) dan [rilis image](docs/runbooks/13-rilis-image.md) untuk memperbarui deployment berbasis digest.
4. Gunakan [runbook operasi](docs/runbooks/07-operasional.md), [akses platform lewat port-forward](docs/runbooks/15-port-forward.md), [TLS DNS-01](docs/runbooks/11-tls-dns01.md), [hardening dan backup](docs/runbooks/10-hardening.md), serta [destroy dan rebuild](docs/runbooks/12-destroy-rebuild.md) selama siklus hidup lab.

[Versi komponen](docs/compatibility.md) · [Keputusan konfigurasi](docs/configuration-decisions.md) · [Simulasi biaya LKE](RUNBOOK-LKE.md) · [Pemulihan dan penutupan](docs/runbooks/08-penutupan.md)
