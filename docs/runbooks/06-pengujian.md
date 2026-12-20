# 06 · Pengujian dan demo

Jalankan dari root repo di zsh. Profil disposable menggunakan PostgreSQL serta RabbitMQ, worker nyata, dan browser Chromium. Docker membuat container sementara dan menghapusnya setelah run. Tidak ada akses Kubernetes pada skrip lokal.

~~~zsh
task verify
task test
task test-chaos
npm --prefix apps/store exec -- playwright install chromium
task test-ui
~~~

| Skenario | Predikat | Bukti |
|---|---|---|
| Sukses stok 10 pesan 2 | COMPLETED, on_hand 8, reserved 0, satu ledger COMMITTED, satu charge dan satu notifikasi | [integration.py](../../tests/integration.py) |
| Decline pesan 2 | CANCELLED setelah inventory.released, saldo 10/0, payment declined | [integration.py](../../tests/integration.py) |
| Stok terakhir | 20 checkout unik dari sesi berbeda, tepat satu pembayaran | [integration.py](../../tests/integration.py) |
| Multi-SKU | Satu SKU kurang, SKU lain tetap sama dan provider tidak dipanggil | [integration.py](../../tests/integration.py) |
| HTTP dan akun | 202 ulang untuk payload ternormalisasi, 409 untuk payload berbeda, 404 lintas sesi | [integration.py](../../tests/integration.py) |
| Crash | Exit 73 setelah commit dan exit 74 setelah confirm, restart lalu saldo tetap benar | [local.py](../../scripts/local.py) dengan RABBITLAB_CHAOS=1 |
| Binding / poison | Audit tetap menerima; notification kehilangan satu binding; replay terarah; JSON rusak sampai DLQ | [delivery.py](../../tests/delivery.py) |
| Browser | 320, 390, 768, 1440 px, drawer Escape, reload, koneksi putus, scope user, status kompensasi dan notifikasi | [browser.mjs](../../tests/browser.mjs) |

Untuk bukti baru, buat direktori privat dan isi RABBITLAB_EVIDENCE. Screenshot data lokal memakai direktori RABBITLAB_BROWSER_EVIDENCE. [Status](../implementation-status.md) menunjukkan mana yang benar-benar dijalankan. Waktu 5/30/120 detik diukur dari handoff dengan toleransi antrean, polling dan clock. Untuk investigasi SQL availability, periksa outbox tertunda sebelum dan sesudah database pulih, serta inbox dan saldo. Pengujian quorum, node drain, broker alarm, hilang mayoritas, webhook, KEDA, NetworkPolicy dan rotasi membutuhkan cluster disposable berizin.

## Demo 15–20 menit

1. Menit 0–3. Terminal pertama membuka tunnel NGF sesuai [bab 05](05-aplikasi.md). Jalankan pemeriksaan katalog dari terminal kedua. Pakai zsh dengan set +x dan path CA publik. Untuk demo lokal, terminal pertama menjalankan **task local** dan terminal kedua memakai URL lokal. Bila memakai akun demo, isi OPERATOR_TOKEN minimal 32 byte secara privat dengan nilai sama pada kedua terminal sebelum menjalankan runner.
2. Menit 3–7. Terminal kedua memakai client HTTP dengan sesi tersimpan di memori dan deadline 75 detik. Untuk melanjutkan setelah interupsi pakai akun demo operator yang sama, lalu **task inspect-order -- UUID**. Muat credential di terminal privat. Gunakan SKU dengan stok tersedia.

   ~~~zsh
   export LAB_URL=https://lab.jai-dev.work:18443
   set +x
   read -r -s 'OPERATOR_TOKEN?Token operator dari Vault: '
   printf '\n'
   export OPERATOR_TOKEN
   task demo -- --demo-account 1 --sku KEI-75 --quantity 2
   ~~~

   **Output ilustrasi** baris Pertama 202 dengan Location /api/v1/orders/UUID, Ulang 202 dengan UUID sama, Konflik 409, lalu COMPLETED dan DELIVERED. Gulir ke event pembayaran dan stok. UI React menjalankan aksi setara lewat Produk → Tambah → Keranjang → Lanjut ke checkout → Buat pesanan. Periksa nilai rupiah dan waktu WIB pada struk.
3. Menit 7–11. Catat saldo SQL dengan [bab 04](04-data.md), jalankan decline, lalu ulangi query. Saldo harus sama. Jalur respons provider hilang memakai **--mode drop**. Jika status belum pasti, tunggu rekonsiliasi dan gunakan UUID yang sama untuk pemeriksaan.

   ~~~zsh
   task demo -- --demo-account 1 --sku KEI-75 --quantity 2 --mode decline
   unset OPERATOR_TOKEN
   ~~~

4. Menit 11–16. Buka Grafana dalam tunnel operator terpisah dari endpoint pelanggan, misalnya **rk -n observability port-forward --address 127.0.0.1 svc/grafana 28602:80** (lihat [bab 15](15-port-forward.md) untuk peta port lengkap). Cari order di VictoriaLogs dengan LogsQL **{namespace="rabbitlab"} "UUID"** dan ambil traceId dari segmen traceparent. Di Tempo gunakan TraceQL **{ span.order_id = "UUID" }** atau cari ID trace. Audit Query menerima parameter order di tunnel operator dan mengurutkan sequence konsumsi. Lihat catu metrik ready dan unacked melalui dashboard.
5. Menit 16–20. Perlihatkan bukti crash lokal atau [screenshot](../../evidence/local/README.md). Jika Grafana belum sehat, gunakan log pod dan query audit, lalu catat trace sebagai belum terbukti. Jangan menjalankan gangguan live sebagai pengganti.

## Beban dan quorum

k6 menguji jalur gateway privat dengan ramp, warm-up dan batas 10 checkout/detik. Atur LAB_RUN_ID unik, LAB_RATE kecil dan jalankan **task scale-test** hanya pada lab yang disetujui. Periksa jumlah order diterima, p95 HTTP dan sisa backlog secara terpisah. Stock habis tetap menghasilkan HTTP 202 di awal.

PerfTest di [Job terpisah](../../tests/perftest/job.yaml) menguji broker tanpa port-forward. Sediakan vhost benchmark, credential khusus dan truststore Java dari CA lab sebelum eksekusi. Pakai queue quorum tersendiri dan hapus setelah bukti direkam. Rancangan Job masih membutuhkan verifikasi image, TLS Java dan NetworkPolicy pada cluster disposable. Bandingkan laju, ukuran 1 KiB, prefetch 1, satu producer dan satu consumer secara setara. Jangan menyamakan hasil PerfTest dengan throughput saga. Gunakan benchmark consumer lokal sebagai pemeriksaan tambahan.

Untuk satu kegagalan broker, catat quorums sehat dan leader sebelum tindakan, catat durasi pemilihan dan confirm pertama setelah pulih. Selesaikan satu skenario dan pulihkan anggota dahulu. Drain satu worker adalah skenario terpisah. PDB berlaku untuk eviction sukarela. Crash dan hilang quorum memerlukan pengujian disposable dengan izin terpisah.

**Perbandingan consumer lokal.** Jalankan **task benchmark** untuk decode schema dan manual ACK pada Node, Go dan Rust dengan 1 KiB, prefetch 1, satu consumer, satu queue quorum baru per bahasa, 100 pesan warm-up dan 1.000 sampel terukur. Runner menampilkan throughput, p50/p95/p99 decode+ACK API dalam mikrodetik, CPU proses dan max RSS. Rust lokal build debug dalam runner. Ini adalah pengukuran jalur consumer pada host yang sama tanpa SQL dan tanpa CPU/memory limit setara Kubernetes. Untuk klaim kapasitas LKE, gunakan image release dan requests/limits identik lalu ulangi setelah broker steady.

**Alert dan rekonsiliasi OTLP.** **task test-alert** menjalankan VictoriaMetrics dan vmalert menggunakan aturan DLQ yang sama, data sampel terkontrol dan notifier blackhole. **task test-trace** memverifikasi induk/anak span Node → Go → Rust melalui receiver OTLP JSON lokal. Periksa Tempo dan Grafana pada profil Kubernetes pada saat bootstrap nyata.

**Gangguan koneksi lokal.** Jalankan **task test-connectivity** untuk menahan broker dan DB milik runner disposable, memutus koneksi AMQP, dan membuktikan relay serta ketiga client kembali memproses transaksi. Runner memeriksa label identitas container dan memulihkannya bila skenario gagal. Uji ini sengaja terpisah dari cluster LKE.
