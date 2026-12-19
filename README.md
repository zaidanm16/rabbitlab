# RabbitLab

Toko periferal simulasi untuk mengikuti pesanan dari HTTP 202, reservasi stok dan pembayaran sampai notifikasi masuk kotak uji. Order dan Notification menggunakan Fastify, Inventory dan Audit menggunakan Go/chi, Payment dan simulator menggunakan Rust/Axum. PostgreSQL menyimpan transaksi dan outbox. RabbitMQ merutekan event antar-service.

| Pembaca | Jalur |
|---|---|
| Operator LKE | [Persiapan](docs/runbooks/00-persiapan.md) → [Cloud Manager](docs/runbooks/01-cloud-manager.md) atau [Terraform](docs/runbooks/02-terraform.md) → [Platform](docs/runbooks/03-platform.md) → [Data](docs/runbooks/04-data.md) → [Aplikasi](docs/runbooks/05-aplikasi.md) → [TLS DNS-01](docs/runbooks/11-tls-dns01.md) → [Hardening/backup](docs/runbooks/10-hardening.md) → [Destroy/rebuild](docs/runbooks/12-destroy-rebuild.md) → [Linode CLI](docs/runbooks/14-linode-cli.md) → [Rilis image](docs/runbooks/13-rilis-image.md) |
| Developer | [Jalankan lokal](#jalankan-lokal) → [Saga dan topologi](docs/architecture.md) → [OpenAPI](contracts/openapi.json), [AsyncAPI](contracts/asyncapi.json), [fixture](contracts/fixtures/) → [Pengujian](docs/runbooks/06-pengujian.md) |
| Presenter | [Demo dua terminal 15–20 menit](docs/runbooks/06-pengujian.md#demo-1520-menit) → [Diagnosis](docs/runbooks/07-operasional.md) |

## Jalankan lokal

Jalankan dari root repo di Bash atau zsh.

~~~bash
task preflight
task verify
task test
task local
~~~

Buka http://127.0.0.1:54173, tambah Apple Magic Keyboard, dan buat pesanan. Buka terminal kedua untuk **task demo**. Ctrl+C menghentikan proses dan container milik run lokal. Semua port runner terikat loopback dan data container bersifat disposable. **python3 scripts/local.py test** dan **python3 scripts/local.py serve** adalah perintah langsung tanpa Task.

- [Status implementasi](docs/implementation-status.md) dan [bukti lokal](evidence/local/README.md)
- [Matriks kompatibilitas](docs/compatibility.md) dan [keputusan konfigurasi](docs/configuration-decisions.md)
- [Simulasi biaya dan panduan LKE](RUNBOOK-LKE.md)
- [Pemulihan dan penutupan](docs/runbooks/08-penutupan.md)
