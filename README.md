# RabbitLab

**Lab RabbitMQ berbentuk toko periferal simulasi.** Buat pesanan dari storefront React, ikuti jejaknya dari HTTP `202 Accepted` hingga notifikasi di kotak uji, lalu ulangi dengan stok habis, pembayaran ditolak, atau respons provider terputus.

[Jalankan lokal](#jalankan-lokal) · [Arsitektur](#arsitektur) · [Platform pendukung](docs/platform.md) · [Pengujian](#pengujian) · [Deploy ke LKE](#deploy-ke-lke)

![Storefront RabbitLab dengan katalog periferal meja kerja](evidence/local/posters/cards-1440.png)

## Yang bisa dicoba

- **Saga pesanan.** Jika stok habis, Order membatalkan pesanan tanpa menunggu pembayaran. Jika stok tersedia, Order menyelesaikan pesanan setelah pembayaran berhasil dan Inventory mencatat pengurangan stok. Jika pembayaran ditolak, Order menunggu reservasi stok dilepas sebelum membatalkan pesanan.
- **Pengiriman at-least-once.** PostgreSQL menyimpan perubahan bisnis dan outbox dalam satu transaksi. Publisher confirm dan deduplikasi melalui inbox menjaga alur ketika pesan dikirim ulang.
- **Retry dan DLQ.** Pesan yang gagal sementara kembali ke subscriber asal setelah jeda 5, 30, dan 120 detik. Pesan yang kehabisan percobaan masuk dead-letter queue.
- **Rekonsiliasi pembayaran.** Saat hasil belum diketahui, Payment memeriksa provider dengan referensi pesanan yang sama. Skenario `drop` memperagakan respons yang terputus setelah provider menyimpan hasil.

## Jalankan lokal

Siapkan Git, Docker yang sedang berjalan, Bash, Python 3.9 atau lebih baru, OpenSSL, dan klien PostgreSQL `psql`. Aplikasi dibangun di host, jadi pasang juga Node.js dengan npm, Go, serta Rust dengan Cargo dan linker sistem. Versi yang dipakai CI: Node.js **26.13.1**, Go **1.25.11**, dan Rust **1.96.0**. Contoh memakai [Task](Taskfile.yml); padanan tanpa Task ada di bawah. Kubernetes tidak diperlukan.

Siapkan akses internet untuk mengunduh dependensi build dan image Docker jika belum tersedia di cache.

1. Klon repo dan jalankan runner:

   ```bash
   git clone https://github.com/zaidanm16/rabbitlab.git
   cd rabbitlab
   task local
   ```

2. Tunggu sampai terminal menampilkan `Local RabbitLab: http://127.0.0.1:54173`. PostgreSQL dan satu broker RabbitMQ berjalan di Docker; runner menyiapkan database dan katalog.
3. Dari root repo di terminal kedua, jalankan `task demo` sebelum checkout di storefront. Demo memesan 2 unit `KEI-75` dari stok awal 10. Checkout pertama dan pengulangan dengan `Idempotency-Key` yang sama menghasilkan `202` dengan ID pesanan yang sama. Payload berbeda dengan kunci yang sama menghasilkan `409`. Saat demo selesai, status pesanan `COMPLETED` dan notifikasi `DELIVERED`.
4. Buka <http://127.0.0.1:54173> untuk mencoba storefront. Tambahkan produk ke keranjang, pilih **Buat pesanan** di checkout, lalu buka detail pesanan untuk melihat status, riwayat event, dan bagian **Notifikasi**.

### Coba skenario gagal

- **Stok tidak cukup:** jalankan `task demo -- --quantity 11`. SKU bawaan `KEI-75` mulai dengan stok 10. Checkout tetap menerima `202`, lalu pesanan menjadi `CANCELLED` tanpa pembayaran.
- **Pembayaran ditolak atau respons putus:**
  1. Hentikan runner dengan **Ctrl+C** dan buat token lokal di terminal privat dengan `openssl rand -hex 32`.
  2. Jalankan blok ini di kedua terminal. Tempel token yang sama saat diminta, lalu tekan **Enter**. Input tidak ditampilkan.

     ```bash
     printf 'Token operator: '
     read -r -s OPERATOR_TOKEN
     printf '\n'
     export OPERATOR_TOKEN
     ```

  3. Jalankan ulang `task local` di terminal pertama. Runner membuat ulang data dan mengisi stok awal. Setelah muncul `Local RabbitLab`, jalankan perintah berikut dari root repo di terminal kedua:

     ```bash
     task demo -- --mode decline
     task demo -- --mode drop
     ```

     Mode `decline` berakhir dengan `CANCELLED` setelah reservasi stok dilepas. Mode `drop` berakhir dengan `COMPLETED` setelah Payment menemukan hasil yang sudah disimpan provider. Lihat [demo lengkap dan skenario operator](docs/runbooks/06-pengujian.md#demo-1520-menit).

Tanpa Task, gunakan `python3 scripts/local.py serve` dan `python3 scripts/demo.py` dengan opsi yang sama, tanpa pemisah `--`. Tekan **Ctrl+C** di terminal runner untuk menghentikan proses dan container lokal. Port terikat ke loopback dan data container dibuat ulang pada setiap sesi.

## Arsitektur

![Profil LKE RabbitLab, dari browser melalui NGINX Gateway Fabric ke aplikasi, dengan RabbitMQ untuk event dan PostgreSQL untuk state.](docs/diagrams/arsitektur-lke.svg)

| Komponen | Teknologi | Tanggung jawab |
| --- | --- | --- |
| [Store](apps/store/README.md) | React, Vite | Katalog, keranjang, checkout, dan riwayat pesanan |
| [Order](apps/order/README.md) · [Notification](apps/notification/README.md) | TypeScript, Fastify | Checkout idempoten, proyeksi status, dan pengiriman ke kotak uji |
| [Inventory](apps/inventory/README.md) · [Audit](apps/audit/README.md) | Go, chi | Reservasi dan ledger stok serta pencatatan metadata event |
| [Payment](apps/payment/README.md) · [Provider](apps/provider/README.md) | Rust, Axum | Intent dan rekonsiliasi pembayaran serta simulasi provider HTTP |
| [Kontrak](contracts/README.md) | OpenAPI, AsyncAPI, CloudEvents | Kontrak HTTP, envelope event, fixture, dan binding RabbitMQ |

Diagram memperlihatkan profil LKE. Runner lokal menyajikan storefront dengan Vite Preview dan memakai HTTP di loopback; koneksi aplikasi ke RabbitMQ tetap memakai AMQPS. Baca alur saga, pemulihan pembayaran, dan matriks routing di [arsitektur RabbitLab](docs/architecture.md).

## Pengujian

| Perintah | Cakupan |
| --- | --- |
| `task test` | Integrasi checkout dan saga, delivery, serta restore lokal |
| `task test-chaos` | Crash setelah commit SQL atau publisher confirm, lalu pemulihan worker |
| `task test-retry` | Jeda retry Inventory 5, 30, dan 120 detik hingga pesanan selesai |
| `task test-ui` | Tes lokal dan alur storefront di Chromium. Pasang Chromium Playwright beserta dependensi sistem terlebih dahulu. |
| `task preflight` | Cek toolchain platform dan, jika `LAB_CONFIG` disetel, akses baca ke cluster. |
| `task verify` | Periksa kode, jalankan unit test, build storefront, dan validasi manifest. Perlu `kubectl` untuk Kustomize dan `rustfmt` untuk cek format Rust. |

Hentikan `task local` sebelum menjalankan tes integrasi atau browser karena runner tes memakai port yang sama. Untuk memasang Chromium Playwright, jalankan `npm --prefix apps/store ci --ignore-scripts`, lalu `npm --prefix apps/store exec -- playwright install chromium`. Di Linux yang didukung Playwright, gunakan `playwright install --with-deps chromium` pada perintah kedua jika dependensi sistem belum terpasang.

Lihat [runbook pengujian](docs/runbooks/06-pengujian.md) untuk prasyarat tiap skenario, [bukti lokal](evidence/local/README.md) untuk hasil dan screenshot, dan [status implementasi](docs/implementation-status.md) untuk skenario yang sudah dan belum dijalankan.

## Deploy ke LKE

Profil Linode Kubernetes Engine (LKE) mengakses storefront lewat tunnel privat, tanpa NodeBalancer publik. Pembuatan cluster dan resource cloud menimbulkan biaya. Tinjau [estimasi biaya](RUNBOOK-LKE.md#estimasi-kerja-satu-hari) dan siapkan rencana [penutupan lab](docs/runbooks/08-penutupan.md) sebelum membuat cluster.

Platform memakai Argo CD, CloudNativePG, RabbitMQ Cluster Operator, Vault Secrets Operator, KEDA, dan NGINX Gateway Fabric. Telemetri memakai Alloy, VictoriaMetrics, VictoriaLogs, Tempo, dan Grafana.

1. Siapkan toolchain dan cluster dengan [panduan persiapan](docs/runbooks/00-persiapan.md), lalu pilih [Cloud Manager](docs/runbooks/01-cloud-manager.md) atau [Terraform](docs/runbooks/02-terraform.md).
2. Ikuti [bootstrap platform](docs/runbooks/03-platform.md), [fase data](docs/runbooks/04-data.md), dan [deploy aplikasi](docs/runbooks/05-aplikasi.md).
3. Gunakan [panduan GitOps](gitops/README.md) dan [rilis image](docs/runbooks/13-rilis-image.md) untuk memperbarui deployment berbasis digest.
4. Gunakan [runbook operasi](docs/runbooks/07-operasional.md), [akses platform lewat port-forward](docs/runbooks/15-port-forward.md), [TLS DNS-01](docs/runbooks/11-tls-dns01.md), [hardening dan backup](docs/runbooks/10-hardening.md), serta [destroy dan rebuild](docs/runbooks/12-destroy-rebuild.md) selama siklus hidup lab.

[Versi komponen](docs/compatibility.md) · [Keputusan konfigurasi](docs/configuration-decisions.md)
