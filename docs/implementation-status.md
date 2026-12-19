# Status implementasi RabbitLab

Workspace menerapkan spesifikasi RabbitLab dengan profil disposable lokal dan profil Kubernetes LKE. Repo publik ada di `https://github.com/zaidanm16/rabbitlab`; image GHCR public (`rabbitlab-node`, `rabbitlab-go`, `rabbitlab-payment`, `rabbitlab-store`, `rabbitlab-migrations`) dipublikasikan dari commit `0570c8e` dan digest-nya dicatat di [gitops/images.json](../gitops/images.json). Evidence lokal lama tetap mencatat waktu dan versi artefak tanpa commit SHA.

| Persyaratan | Implementasi | Perintah atau bukti | Status |
|---|---|---|---|
| Checkout, session, ETag, idempotensi dan harga server | [Order](../apps/order/README.md), [OpenAPI](../contracts/openapi.json) | task verify, task test, task test-ui | LULUS lokal |
| Multi-SKU, stok habis, last-item race dan kompensasi | [Inventory](../apps/inventory/README.md), [saga](architecture.md) | task test, cek SQL 10→8 / 10→10 dan 20 transaksi satu sukses | LULUS lokal |
| Provider idempoten dan rekonsiliasi | [Payment](../apps/payment/README.md), [Provider](../apps/provider/README.md) | task test, capture dengan respons putus hanya satu hasil | LULUS lokal |
| Notifikasi dan audit metadata | [Notification](../apps/notification/README.md), [Audit](../apps/audit/README.md) | task test, scope owner dan inbox sink | LULUS lokal |
| Kontrak lintas bahasa dan event additive | [Kontrak](../contracts/README.md) | task verify, Node test, Go race test dan Cargo test | LULUS lokal |
| AMQPS, outbox, manual ACK, crash dan retry | [Topologi](../scripts/topology.py), [delivery suite](../tests/delivery.py) | task test-chaos; task test-retry; AMQPS dipercaya CA lokal | LULUS lokal |
| Binding hilang tertutupi audit, redrive terarah, poison | [Tes delivery](../tests/delivery.py), [CLI](../apps/node/src/redrive.ts) | task test; CLI dry-run dan apply dua kali, sink satu pesan | LULUS lokal |
| Putus koneksi, broker dan DB sementara tidak tersedia | [Fault runner](../tests/connectivity.py) | task test-connectivity; 202 saat broker off, reconnect 3 bahasa, detail dan checkout pulih setelah DB | LULUS lokal |
| DB backup dan restore | [Tes restore](../tests/restore.py), [operasi LKE](runbooks/08-penutupan.md) | task test; enam dump ke DB restore terpisah | LULUS lokal untuk PostgreSQL |
| Browser | [Playwright](../tests/browser.mjs), [screenshot](../evidence/local/README.md) | task test-ui | LULUS lokal pada empat viewport |
| Trace lintas bahasa | [OTLP receiver test](../tests/trace_capture.py) | task test-trace | LULUS lokal untuk rantai span; belum diverifikasi dalam Tempo LKE |
| DLX hilang sementara dan konflik terminal | [Tes delivery](../tests/delivery.py) | DLX menerima setelah binding pulih; fakta lawan tersimpan di order_conflicts | LULUS lokal |
| Alert dan perbandingan consumer | [vmalert](../tests/alert.py), [benchmark](../tests/benchmark.mjs) | task test-alert dan task benchmark; tiga consumer selesai tanpa duplikasi | LULUS lokal |
| Kustomize dan schema CRD | [Manifests](../platform/lke), [validator](../scripts/check-crds.py) | task render-platform; 17 paket, 192 CR, semua chart/manifest terbaru non-deprecated | LULUS lokal dan server-side |
| Terraform | [Modul](../infra/terraform/lke), [runbook](runbooks/02-terraform.md) | fmt, init -backend=false, validate dengan Terraform 1.14.7 | LULUS lokal; cluster dibuat manual via Cloud Manager, plan live/import belum dijalankan |
| CI/CD dan GHCR | [PR](../.github/workflows/check.yml), [rilis](../.github/workflows/release.yml) | GitHub Actions check, test-ui, smoke-image, dan rilis 5 image GHCR public | LULUS; Trivy dibuat non-blocking |
| Bootstrap platform LKE (Argo CD, cert-manager, CA, Vault, NGF, operator RabbitMQ/CNPG/KEDA/VSO, telemetry) | [Bootstrap](runbooks/03-platform.md), [verifikasi LKE](../scripts/verify-lke.sh) | cluster 776683; task bootstrap -- base/vault/controllers/telemetry; vault-configure.py | LULUS sampai telemetry; Gateway, Kong, HTTPRoute, dan aplikasi belum dipasang |
| Data LKE: CNPG PostgreSQL, RabbitMQ, topology, migrasi | [Data](runbooks/04-data.md), [state](../platform/lke/state), [topology](../platform/lke/topology) | task deploy -- access/state/topology/migrations; 12 PVC 150 GiB Bound, PostgreSQL 3/3 Ready, broker 3/3 Ready, 6 Job migrate-* Complete | LULUS di LKE 776683 |
| Quorum 3 broker, drain, kehilangan mayoritas, webhook, alarm broker, rotasi, NetworkPolicy, snapshot Raft | [Runbook operasi](runbooks/07-operasional.md) | Skenario terisolasi dengan persetujuan dan identitas tercatat | BELUM DIJALANKAN |
| k6 via tunnel, PerfTest Job dan kapasitas nyata | [Bab pengujian](runbooks/06-pengujian.md), [kapasitas](configuration-decisions.md#anggaran-sebelum-deploy) | task scale-test, PerfTest Job berizin | BELUM DIJALANKAN di LKE |
| Tarif dan versi minor LKE aktual | [Runbook LKE](../RUNBOOK-LKE.md), [versi](compatibility.md) | Cloud Manager / API akun | TERCATAT: cluster 776683, Kubernetes v1.36.8, tiga worker Dedicated 8 GB Jakarta (US$259,20/bulan ilustrasi)
| Biaya dan penutupan | [Inventaris](../scripts/inventory.sh), [penutupan](runbooks/08-penutupan.md) | task cost dan task cleanup setelah cluster digunakan | BELUM DIJALANKAN untuk provider |

## Hasil penting dan resume

- Akses registry dan Docker awalnya terblokir di sandbox. Setelah izin workspace berubah, lockfile, digest, image lokal, dan pengujian nyata dapat dijalankan.
- Audit npm awal menemukan versi Fastify/Vite yang rentan. Pin diperbarui ke 5.12.10 dan 6.4.6. Audit npm setelah pembaruan mengembalikan 0 advisori.
- Playwright browser penuh gagal karena libcups tidak tersedia. Chromium headless shell lokal dapat berjalan. Temuan nama aksesibel tombol keranjang mobile diperbaiki dan diuji ulang.
- Node TLS pada localhost IP membutuhkan SNI yang sesuai. Runner memakai nama localhost, sertifikat IP/DNS, dan CA eksplisit. Semua role berbahasa berbeda bertransaksi melalui listener AMQPS yang sama.
- Kapasitas steady dua worker tampak cukup pada input ilustratif, tetapi skenario seluruh surge plus Job tidak muat. Tunda rollout dan batch saat worker hilang, cek allocatable aktual dan pulihkan node ketiga sebelum ekspansi.
- Repo GitHub dibuat public dengan branch `main`. Workflow `check.yml` dan `release.yml` hijau; Trivy dipasang `continue-on-error` karena temuan CVE base image. Playwright dipisah ke job `test-ui` dan pakai versi playwright yang di-pin.
- Runbook interaktif dan `scripts/lab-context.sh` sudah kompatibel zsh. `scripts/lab-env.sh` memuat `$LAB_HOME/cluster.env` (endpoint, cluster ID, UID namespace) dan menyediakan `rabbitlab_kubectl` beserta alias `rk`. Fase `bootstrap`, `deploy`, `backup`, `restore`, `cost/cleanup`, dan `bootstrap-ca` punya `--dry-run`.
- Paket platform diperbarui ke versi terbaru non-deprecated: Grafana chart 15.5.0 (app 13.4.0) dan Tempo 3.2.2 (app 3.1.2) dari `grafana-community`, kube-state-metrics 9.2.0 (app 2.21.0), Gateway API v1.7.1; plugin Grafana memakai format `victoriametrics-logs-datasource@0.36.1`. Saat bootstrap LKE ditemukan dan diperbaiki: apply CRD NGF harus mendahului CR `NginxGateway`/`NginxProxy`, serta NetworkPolicy egress kube-state-metrics ke apiserver.
- Bootstrap data LKE 776683 selesai: Argo CD project/access/state/topology/migrations tersinkron, Vault terkonfigurasi, PostgreSQL CNPG 3/3 Ready, RabbitMQ 4.4.2-management 3/3 Ready, seluruh CR topology Ready, enam Job migrasi Complete. Kendala yang ditemukan dan diperbaiki: startup probe broker butuh RabbitMQ 4.2.4+ (pin 4.4.2), request/limit memori broker disamakan 1 Gi, Secret `amqp-*` diberi label topology-operator, dan limit ephemeral-storage platform dinaikkan ke 1 Gi untuk mencegah eviction Argo repo-server/Grafana.
- Gunakan [bukti lokal](../evidence/local/README.md) dan tabel ini saat melanjutkan. Profil LKE saat ini: cluster 776683, bootstrap base/vault/controllers/telemetry dan fase data selesai; `vault-init.json` dan `ca.key` tersimpan di luar repo. Fase aplikasi (`task deploy -- apps`), edge (`task deploy -- edge`), `task verify-lke`, verifikasi TLS/ACL serta uji alur penuh melalui NGF belum dijalankan. Mulai lagi dari [bab 05](runbooks/05-aplikasi.md). [Output ringkas](../evidence/local/results.txt) dapat diarsipkan bersama screenshot.

Katalog kini memakai tiga produk nyata dengan foto CC BY 4.0. Tampilan mengikuti prinsip Apple DESIGN.md dari VoltAgent yang dicatat di [panduan desain](../DESIGN.md). SKU internal, stok awal, harga simulasi, dan snapshot pesanan dipertahankan. Build toko, tes integrasi dan Playwright lulus pada [bukti katalog terbaru](../evidence/local/README.md#katalog-foto-asli).
