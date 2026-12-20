# 05 · Penerapan aplikasi dan akses privat

Repo dan package GHCR bersifat public. Workflow [PR](../../.github/workflows/check.yml) tidak memublikasikan paket. Workflow [rilis](../../.github/workflows/release.yml) dipicu manual dari main yang ditinjau. Pipeline membangun linux/amd64, membuat SBOM dan provenance, memindai OCI, lalu mendorong artefak yang sama dengan tag commit. Panduan langkah demi langkah (trigger workflow, ambil digest, update `gitops/images.json`, render, deploy, verifikasi, rollback) ada di [bab 13](13-rilis-image.md). Node mengemas Order dan Notification, Go mengemas Inventory dan Audit, Rust mengemas Payment dan Provider. Konsumsi commit yang sama untuk perubahan bersama atau kontrak. Periksa kompatibilitas saat hanya satu kelompok diubah.

Dari zsh di root repo setelah [migrasi](04-data.md).

~~~zsh
source scripts/lab-env.sh
export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
export LAB_REVISION=$(git rev-parse HEAD)
lab_identify
task deploy -- apps --dry-run
task deploy -- apps
# edge TLS harus siap sebelum Gateway listener https valid; lihat troubleshooting bab 11 bila gagal
rk -n rabbitlab wait --for=condition=Ready certificate/rabbitlab-edge --timeout=300s
task deploy -- edge --dry-run
task deploy -- edge
task verify-lke
rk -n rabbitlab get deployment,pod,gateway,httproute,svc -o wide
~~~

`gitops/argocd/` berisi AppProject dan tujuh Application; root Application `rabbitlab-root` menyinkronkan definisi itu dari Git. `rabbitlab-apps` dan `rabbitlab-edge` memakai automated sync + selfHeal, sedangkan `access`, `state`, `topology`, dan `migrations` tetap manual lewat `task deploy -- <fase>`. Promosi image: ubah `gitops/images.json`, jalankan `task render-platform` (menulis digest ke `platform/lke/apps/kustomization.yaml` dan `platform/lke/migrations/kustomization.yaml`), lalu commit/push; aplikasi/edge tersinkron otomatis.

**Hasil run LKE 776683** semua Deployment aplikasi Available (termasuk `rabbitlab-nginx` 2/2), Gateway `rabbitlab` Programmed, HTTPRoute `rabbitlab` dan `rabbitlab-mesh` Accepted/ResolvedRefs, lalu `task verify-lke` lulus. Uji transaksi lewat tunnel HTTPS menghasilkan order `COMPLETED` dengan event `order.created.v1`, `inventory.reserved.v1`, `payment.captured.v1`, `inventory.committed.v1`, `order.completed.v1`.

Edge dan mesh memakai data plane NGF yang sama di `platform/lke/edge/gateway.yaml`: listener `https` 443 untuk `lab.jai-dev.work` (`/api` ke Kong, `/` ke store) dengan sertifikat Let's Encrypt DNS-01 via Porkbun (`letsencrypt-production`, lihat [bab 11](11-tls-dns01.md)), listener `https-broker` 443 untuk `broker.jai-dev.work` (HTTPRoute `rabbitlab-broker` ke RabbitMQ Management `broker:15671` via `BackendTLSPolicy` + CA `rabbitlab-trust`), dan listener `mesh` HTTP 80 untuk HTTPRoute `rabbitlab-mesh` (`/api/v1` ke order-api, `/internal/stock` ke inventory, `/internal/inbox` ke notification-api, `/internal/charges` ke provider). Akses `broker.jai-dev.work` memakai tunnel NGF privat yang sama dengan storefront (`https://broker.jai-dev.work:18443`), bukan NodeBalancer publik. Env Order API/Payment/Kong diarahkan ke `http://rabbitlab-nginx.rabbitlab.svc:80` dan `PUBLIC_ORIGIN` ke `https://lab.jai-dev.work:18443`; NetworkPolicy hanya mengizinkan pemanggil ke NGF dan NGF ke backend, bukan koneksi langsung antar-service. Setelah mengubah `platform/lke/apps/kong-config.yaml`, restart Kong agar config baru terbaca: `rk -n rabbitlab rollout restart deployment/kong`. AMQP/PostgreSQL tetap langsung (bukan HTTP) dan listener mesh belum memakai mTLS.

Jika `rabbitlab-nginx` 0/2 dengan log agent `dial tcp ...:443: i/o timeout` ke `ngf-nginx-gateway-fabric.nginx-gateway.svc`, periksa NetworkPolicy `ngf-data-plane` egress ke namespace `nginx-gateway` pada port target `8443` (Service 443 → targetPort 8443). Jika pod `audit` 503 `database unavailable` padahal PostgreSQL sehat, cek log Postgres: `audit_runtime` append-only pada `audit_events`, sehingga readiness check harus memakai tabel `outbox` (perbaikan di image Go commit `e1f38b2`). Jika `verify-lke` timeout di `rabbitmqctl list_queues`, pakai `--local` per pod broker (sudah diterapkan di `scripts/verify-lke.sh` karena agregasi cluster-wide RabbitMQ 4.4.2 bisa timeout).

Jika `task deploy -- edge` gagal dengan `false` pada pemeriksaan HTTPRoute (atau `task verify-lke` gagal setelah Gateway `Programmed`) padahal semua Deployment aplikasi `1/1`, periksa `rk -n rabbitlab get certificate rabbitlab-edge,order,challenge` dan `rk -n rabbitlab describe httproute rabbitlab`. Penyebab umum: Secret `rabbitlab-edge-tls` belum ada karena `Certificate/rabbitlab-edge` belum Ready; listener HTTPS Gateway menjadi `InvalidCertificateRef` dan HTTPRoute `rabbitlab` berstatus `Accepted=False` (`The Listener is invalid for this parent ref`). `Certificate/rabbitlab-edge` diterapkan dari `platform/lke/certificates` saat fase `vault`, bukan oleh Application Argo `rabbitlab-edge`. Selesaikan penerbitan sertifikat di [bab 11](11-tls-dns01.md) (Secret Porkbun dan ACME order), tunggu `Certificate` Ready dan listener valid, lalu ulangi `task deploy -- edge` dan `task verify-lke`.

Jika ImagePullBackOff, periksa nama package public GHCR, digest di Deployment, dan event pod. Pulihkan pin sebelumnya di PR bila migrasi masih kompatibel. Jangan tampilkan isi Secret. Tunggu health endpoint, cek checkout, dan korelasi order sampai audit serta trace.

Terminal pertama membuka tunnel ke **Service data plane NGF** yang memiliki port 443. Verifikasi nama aktual dan jenisnya. Pakai hostname `lab.jai-dev.work` di hosts Windows/WSL (`127.0.0.1 lab.jai-dev.work`); tidak perlu trust CA lab untuk edge karena sertifikat edge diterbitkan Let's Encrypt production. Hapus mapping setelah demo. Tunnel tidak membuka port broker atau Kong Admin.

~~~zsh
source scripts/lab-env.sh
lab_identify
read -r 'NGF_SERVICE?Nama Service data plane NGF di namespace rabbitlab: '
rk -n rabbitlab get svc "$NGF_SERVICE" -o json |
  jq -e '.spec.type=="ClusterIP" and any(.spec.ports[]; .port==443)'
rk -n rabbitlab port-forward --address 127.0.0.1 "svc/$NGF_SERVICE" 18443:443
~~~

Terminal kedua.

~~~zsh
curl --noproxy lab.jai-dev.work --resolve lab.jai-dev.work:18443:127.0.0.1 \
  --fail-with-body -sS https://lab.jai-dev.work:18443/api/v1/catalog | jq -e 'length > 0'
~~~

**Output ilustrasi** true. Cek **/api/v1/orders** tanpa sesi menghasilkan HTTP 401 dan JSON. Cek path UI langsung **/pesanan**. Beda 404 dari Kong dan React dengan content type serta log request ID. Cek 429 lewat load test berizin dengan batas waktu. Gunakan [demo](06-pengujian.md#demo-1520-menit) dan [bukti lokal](../../evidence/local/README.md) untuk perbandingan.
