# Platform pendukung RabbitLab

Diagram ini mengikuti profil LKE yang dideklarasikan di repo. Nama paket, namespace, versi chart, dan versi aplikasi berasal dari [manifest paket](../platform/packages.json) dan [lock upstream](../platform/upstream.lock.json). Hasil verifikasi cluster dicatat di [status implementasi](implementation-status.md). Untuk alur HTTP dan event bisnis saat checkout, lihat [arsitektur aplikasi](architecture.md).

[LKE](#lke-dan-storage) · [RabbitMQ](#rabbitmq) · [CloudNativePG](#cloudnativepg) · [Vault dan VSO](#vault-dan-vso) · [cert-manager](#cert-manager-dan-porkbun) · [KEDA](#keda) · [Argo CD](#argo-cd-dan-redis) · [Gateway](#gateway-api-ngf-dan-kong) · [Observability](#observability) · [Backup](#backup)

## LKE dan storage

![Terraform menyediakan control plane LKE dan satu pool tiga worker. Workload meminta volume lewat PVC yang dilayani Linode Block Storage CSI.](diagrams/platform-lke.svg)

| Bagian | Konfigurasi |
| --- | --- |
| Infrastruktur | Satu cluster di `id-cgk` (Jakarta), satu pool berisi tiga worker. Modul meminta SKU Dedicated melalui variabel `worker_type` dan versi minor melalui `kubernetes_minor`. Terraform 1.14.7 dan provider Linode 4.11.0 dipin. |
| Control plane | `high_availability: false` pada modul. ACL default aktif dan memerlukan CIDR operator jika diaktifkan. Jumlah node pool ditetapkan ke tiga. |
| Storage | `linode-block-storage` untuk 60 GiB broker, 30 GiB CNPG, 30 GiB Vault, dan 30 GiB backend telemetry. Backup meminta tambahan 10 GiB lewat `linode-block-storage-retain`. Total deklaratif **13 PVC dan 160 GiB**. |
| Penempatan dan jaringan | RabbitMQ serta CNPG memakai anti-affinity wajib per hostname. NGF menyebarkan replika data plane per hostname. NetworkPolicy mengatur ingress/egress workload dan egress namespace controller. |

Kehilangan satu worker mengurangi kapasitas untuk rollout, migrasi, dan pekerjaan backup. Syarat anti-affinity broker dan CNPG membuat instance ketiga menunggu hostname yang memenuhi syarat. [Modul Terraform](../infra/terraform/lke/main.tf) · [Kebijakan runtime](../platform/policies/runtime.yaml) · [Kebijakan jaringan platform](../platform/policies/platform-network.yaml) · [Anggaran kapasitas](configuration-decisions.md#anggaran-sebelum-deploy).

## RabbitMQ

![Cluster Operator mengelola tiga broker. Topology Operator mengelola vhost commerce. Event masuk ke quorum queue dan jalur retry kembali ke subscriber asal atau DLQ.](diagrams/platform-rabbitmq.svg)

| Bagian | Konfigurasi |
| --- | --- |
| Cluster | `RabbitmqCluster/broker` di `rabbitlab`, RabbitMQ 4.4.2, tiga anggota, ClusterIP, PVC 20 GiB per anggota, dan PDB `minAvailable: 2`. Broker meminta CPU 350m dengan limit 2 CPU. Request dan limit memori sama-sama 1 GiB. Grace period 120 detik. |
| Transport | AMQPS 5671, API manajemen HTTPS 15671, metrics TLS 15691. Listener non-TLS dinonaktifkan. Klien memverifikasi sertifikat broker dengan CA lab. Broker memakai autentikasi akun AMQP dan tidak meminta sertifikat klien. |
| Topologi | Vhost `commerce`; durable topic exchange `commerce.events`; lima subscriber bisnis (Order, Inventory, Payment, Notification, Audit). Tiap subscriber memiliki satu queue utama, tiga retry queue, satu DLQ, dan direct exchange `commerce.<subscriber>.control`. Semua queue dideklarasikan sebagai quorum dengan tiga anggota awal. Mayoritas dua anggota diperlukan untuk queue beranggotakan tiga. |
| Batas queue | Queue utama dan retry berkapasitas 64 MiB masing-masing dan memakai delivery limit 12. DLQ berkapasitas 128 MiB dengan `x-delivery-limit: -1`. Overflow memakai `reject-publish`. Policy utama dan retry memakai dead-lettering at-least-once. |
| Retry dan DLQ | Handoff aplikasi menerbitkan `retry.5`, `retry.30`, atau `retry.120` ke exchange kontrol subscriber. TTL queue adalah 5.000, 30.000, atau 120.000 ms. Saat TTL habis, DLX merutekan `deliver` ke queue utama yang sama. Routing `dead` menuju DLQ. Internal DLX publisher confirm timeout 30 detik. |
| Alarm dan protokol | Disk minimum 2 GB, watermark memori 600 MiB, heartbeat 15 detik, maksimum 128 channel per koneksi, pesan maksimum 131.072 byte, dan `queue_leader_locator: balanced`. |
| Izin | Publisher, consumer, dan scaler KEDA memakai akun terpisah. TopicPermission membatasi routing publisher. Consumer membaca queue sendiri. KEDA memakai izin queue Inventory untuk passive declare. |

[Manifest broker](../platform/lke/state/broker.yaml) · [PDB](../platform/lke/state/broker-pdb.yaml) · [Topology Operator CR](../platform/lke/topology/rabbitmq.yaml) · [Kontrak routing](architecture.md#topologi-dan-izin).

## CloudNativePG

![CNPG mengelola primary PostgreSQL dan dua standby. Aplikasi masuk melalui postgres-rw. WAL mengalir dari primary ke standby, masing-masing memakai PVC 10 GiB.](diagrams/platform-cnpg.svg)

| Bagian | Konfigurasi |
| --- | --- |
| Cluster | `Cluster/postgres` di `rabbitlab` memakai PostgreSQL 17 dengan image digest, tiga instance dan PVC 10 GiB per instance. Request 280m CPU dan 512 MiB RAM, limit 1 CPU dan 1 GiB RAM. |
| Replikasi | Primary melayani write via `postgres-rw.rabbitlab.svc:5432`. Dua standby mereplikasi WAL, dan CNPG menangani promosi serta perubahan endpoint primary. Manifest tidak menetapkan synchronous replication. |
| Database dan role | Enam database logis dalam satu cluster, yaitu `order`, `inventory`, `payment`, `provider`, `notification`, dan `audit`. Tiap database dimiliki role `*_migration` dan memiliki role `*_runtime`. Batas 20 koneksi per role, serta 10 untuk `audit_read`. `Database` CR menetapkan reclaim policy `retain`. |
| Akses TLS | `pg_hba` mengharuskan `hostssl` dan `scram-sha-256` untuk role yang tercantum. URL dari Vault memakai `sslmode=verify-full` dan CA dari mount `/db-ca/ca.crt`. |
| Parameter | `max_connections=140`, `shared_buffers=256MB`, `wal_keep_size=256MB`, dan `password_encryption=scram-sha-256`. Migrasi berjalan dalam Job per service dan dicatat di `schema_migrations`. |

[Manifest CNPG](../platform/lke/state/postgres.yaml) · [Migrasi](../platform/lke/migrations/jobs.yaml) · [Fase data](runbooks/04-data.md).

## Vault dan VSO

![VSO meminta token Kubernetes, login ke Vault active via TLS, membaca path KV v2 yang diizinkan, lalu menyinkronkan Secret untuk workload.](diagrams/platform-vault.svg)

| Bagian | Konfigurasi |
| --- | --- |
| Vault | Tiga anggota Raft di `rabbitlab-vault`, PVC 10 GiB per anggota. Listener TLS di 8200 dan komunikasi cluster di 8201. VSO memakai `vault-active.rabbitlab-vault.svc:8200` dengan verifikasi CA dan nama server. Injector dan UI dinonaktifkan. |
| Init dan audit | Init satu anggota. Prosedur bootstrap meminta lima share dengan ambang unseal tiga. Unseal dilakukan manual. Kubernetes Auth memakai `TokenReview` dan audit Vault diarahkan ke stdout. |
| Autentikasi VSO | Dua replika controller dengan PDB minimum satu. `VaultAuth` memakai ServiceAccount `vault-sync`, audience `vault`, token Kubernetes 600 detik, dan role tersendiri per jenis Secret. Vault menetapkan token TTL 10 menit dan maksimum 20 menit. |
| Sinkronisasi | `VaultStaticSecret` membaca mount KV v2 `kv`, path `rabbitlab/<nama>`, dan menulis Secret Opaque. Refresh setiap 60 detik. Contoh tujuan adalah `db-order`, `amqp-keda`, dan `order-auth`. |
| Batas perubahan | Refresh VSO memutakhirkan Secret Kubernetes. Rotasi tetap memerlukan perubahan kredensial di backend serta pembaruan workload yang membaca Secret melalui environment. |

[Values Vault](../platform/values/vault.yaml) · [Values VSO](../platform/values/vso.yaml) · [Manifest akses](../platform/lke/access/vault-sync.yaml) · [Konfigurasi auth dan KV](../scripts/vault-configure.py).

## cert-manager dan Porkbun

![cert-manager menggunakan webhook Porkbun untuk TXT challenge Let's Encrypt. ClusterIssuer CA internal menerbitkan sertifikat broker dan Vault.](diagrams/platform-cert-manager.svg)

| Bagian | Konfigurasi |
| --- | --- |
| Controller | cert-manager controller, webhook, dan cainjector masing-masing dua replika, dengan PDB minimum satu. CRD diaktifkan dan dipertahankan oleh chart. |
| Edge | `Certificate/rabbitlab-edge` untuk `lab.jai-dev.work`, memakai `letsencrypt-production` dan menyimpan sertifikat di `rabbitlab-edge-tls`. Issuer staging tersedia untuk menguji alur DNS-01. |
| Solver | Webhook Porkbun menulis TXT challenge dan membaca API key dari Secret `porkbun-api-credentials`. Let's Encrypt memvalidasi record DNS. Gateway memuat sertifikat hasil penerbitan dari Secret. |
| Internal | `ClusterIssuer/rabbitlab-ca` merujuk Secret CA lab dan menerbitkan `broker-tls` serta `vault-tls`. Broker mencantumkan DNS Service dan wildcard pod, sedangkan Vault mencantumkan Service active dan wildcard peer. Manifest `Certificate` meminta durasi 720 jam serta `renewBefore: 168h` untuk ketiganya. |

[Values cert-manager](../platform/values/cert-manager.yaml) · [Values webhook Porkbun](../platform/values/porkbun-webhook.yaml) · [Issuer](../platform/lke/certificates/issuers.yaml) · [Certificate](../platform/lke/certificates/certificates.yaml) · [Runbook DNS-01](runbooks/11-tls-dns01.md).

### CA internal RabbitLab

`$LAB_HOME/ca.crt` dan `$LAB_HOME/ca.key` adalah root CA privat untuk TLS internal cluster. Private key hanya disimpan di workstation dan Secret `cert-manager/rabbitlab-ca`; workload hanya menerima `ca.crt` publik. `scripts/bootstrap-ca.sh` menyiapkan:

| Objek | Isi | Dipakai oleh |
| --- | --- | --- |
| Secret `cert-manager/rabbitlab-ca` | `ca.crt` + `ca.key` | `ClusterIssuer/rabbitlab-ca` untuk menerbitkan `broker-tls` (RabbitMQ) dan `vault-tls` (Vault). |
| ConfigMap `rabbitlab-trust` di `rabbitlab`, `rabbitlab-vault`, `rabbitmq-system`, `observability` | `ca.crt` | Workload AMQPS (`AMQP_CA_FILE`/`SSL_CERT_FILE` di `/trust/ca.crt`), operator topologi RabbitMQ, backup RabbitMQ (`NODE_EXTRA_CA_CERTS`), dan Alloy untuk scrape RabbitMQ TLS. |
| Secret `rabbitlab/vault-ca` | `ca.crt` | `VaultConnection` VSO (`caCertSecretRef`) dan CronJob backup Vault (`VAULT_CACERT`). |

CA ini tidak dipakai untuk HTTPS edge `lab.jai-dev.work` (Let's Encrypt DNS-01 via Porkbun), koneksi PostgreSQL CNPG (memakai `postgres-ca` sendiri), atau HTTP mesh antar-service NGF port 80 (masih plaintext). Tool lokal (`scripts/demo.py`, `scripts/verify-bindings.py`) memakai `$LAB_HOME/ca.crt` untuk verifikasi endpoint internal. Jangan commit `ca.key`; mengganti CA akan memutus trust semua sertifikat internal dan workload.

## KEDA

![KEDA membaca jumlah pesan ready di queue Inventory. Metrics Server menyediakan metrik eksternal untuk HPA yang mengatur satu hingga tiga replika.](diagrams/platform-keda.svg)

| Bagian | Konfigurasi |
| --- | --- |
| Controller | Operator, metrics server, dan admission webhook masing-masing dua replika dengan PDB minimum satu. |
| Sumber metrik | `ScaledObject/inventory` memakai RabbitMQ `QueueLength` lewat AMQP dengan TLS. Passive declare menghitung pesan **ready** pada `commerce.inventory.v1`. `TriggerAuthentication` membaca URL dan flag TLS dari `amqp-keda` serta CA dari `broker-tls`. |
| Target | Deployment `inventory`, minimum satu dan maksimum tiga replika, target 20 pesan ready per replika. Polling 10 detik, cooldown 120 detik, dan stabilisasi scale-down HPA 120 detik. Dengan minimum satu replika, HPA mengendalikan skala turun dalam rentang 1–3. |
| Fallback dan GitOps | Fallback satu replika setelah tiga kegagalan scaler. Argo CD mengabaikan perubahan `/spec/replicas` pada Deployment Inventory. |

[Values KEDA](../platform/values/keda.yaml) · [ScaledObject dan auth](../platform/lke/apps/keda.yaml) · [Pengecualian Argo CD](../gitops/argocd/applications.yaml).

## Argo CD dan Redis

![Argo CD membaca Git, merender manifest, dan mengelola tujuh child Application. Fase data sinkron manual, apps edge dan backup otomatis. Redis menyediakan cache Argo CD.](diagrams/platform-argocd.svg)

| Bagian | Konfigurasi |
| --- | --- |
| Komponen | Argo CD server, application controller, dan repo-server masing-masing diset dua replika dengan PDB minimum satu. Service server ClusterIP, ingress dimatikan, TLS server aktif, default RBAC `role:readonly`, dan interval rekonsiliasi 120 detik. ApplicationSet dan Notifications dinonaktifkan. |
| Redis | Chart merender Deployment `argo-argocd-redis` satu replika dan endpoint Service port 6379 sebagai cache internal Argo CD. Manifest aplikasi commerce tidak memakai Redis. |
| Root Application | `rabbitlab-root` membaca branch `main` pada path `gitops/argocd`, lalu merekonsiliasi AppProject dan tujuh Application. Root memakai automated sync, self-heal, dan `prune: false`. |
| Child Application | `access`, `state`, `topology`, dan `migrations` disinkronkan manual sesuai gerbang readiness. `apps`, `edge`, dan `backup` memakai automated sync dan self-heal dengan prune mati. |
| Rilis | Workflow rilis membangun image. `gitops/images.json` menyimpan digest untuk dirender ke overlay Kustomize. Job migrasi memakai nama berversi agar GitOps dapat menjalankan Job baru ketika digest berganti. |

[Values Argo CD](../platform/values/argocd.yaml) · [Bootstrap root](../gitops/bootstrap.yaml) · [Child Applications](../gitops/argocd/applications.yaml) · [Panduan rilis image](runbooks/13-rilis-image.md).

## Gateway API, NGF, dan Kong

![NGF controller membaca Gateway API dan memprogram dua replika data plane. Trafik browser menuju HTTPS, dan Kong meneruskan API ke listener mesh.](diagrams/platform-gateway.svg)

| Bagian | Konfigurasi |
| --- | --- |
| Control plane | Gateway API v1.7.1, kelas `nginx`, dan dua replika NGF controller. Control plane dan data plane memiliki PDB minimum satu. |
| Data plane | `NginxProxy/private-data-plane` meminta dua replika, topology spread hostname dan Service ClusterIP. Jalur privat memakai port-forward loopback 18443 → 443. |
| Edge dan mesh | HTTPS 443 menerima `lab.jai-dev.work`; `/api` menuju Kong dan `/` menuju Store. Mesh HTTP port 80 memetakan `/api/v1` ke Order, `/internal/stock` ke Inventory, `/internal/inbox` ke Notification, dan `/internal/charges` ke Provider. |
| Kong | Dua replika Kong 3.9.1 DB-less, proxy di 8080, status di 8100, Admin API mati. `/api/v1` diteruskan tanpa strip path. Connect/write/read timeout 2/5/8 detik, retries 0. Body maksimal 16 KiB, rate limit 180 permintaan/menit per IP **per replika**, dan `X-Request-ID` diteruskan ke respons. |

[Values NGF](../platform/values/ngf.yaml) · [Gateway dan HTTPRoute](../platform/lke/edge/gateway.yaml) · [Kong](../platform/lke/apps/kong-config.yaml) · [Runbook aplikasi](runbooks/05-aplikasi.md).

## Observability

![Alloy mengumpulkan metrik, log dan trace, lalu mengirimkannya ke VictoriaMetrics, VictoriaLogs dan Tempo. Grafana membaca ketiga backend dan vmalert membaca metrik.](diagrams/platform-observability.svg)

| Komponen | Konfigurasi dan aliran data |
| --- | --- |
| Grafana Alloy | Satu Deployment. Scrape RabbitMQ lewat TLS 15691 pada `/metrics/per-object` tiap 15 detik. Scrape aplikasi, CNPG (9187), cert-manager (9402), Argo CD (8082/8083/8084), NGF (9113), dan kube-state-metrics tiap 30 detik. Ambil log pod dari namespace `rabbitlab` dan terima trace OTLP HTTP port 4318. |
| kube-state-metrics | Mengekspos status objek Kubernetes, termasuk replika StatefulSet, fase pod, dan status PVC. Alloy melakukan scrape ke `kube-state-metrics:8080`. |
| VictoriaMetrics | Remote write ke port 8428, path `/api/v1/write`. PVC 10 GiB, retensi 3 hari. Datasource Prometheus default di Grafana serta sumber query dan penyimpanan hasil evaluasi vmalert. |
| VictoriaLogs | Menerima Loki push dari Alloy di port 9428. PVC 10 GiB, retensi 3 hari. Grafana memakai plugin `victoriametrics-logs-datasource@0.36.1`. |
| Tempo | Alloy melakukan batch trace dengan timeout 2 detik dan ukuran batch 256, lalu mengirim OTLP gRPC ke 4317. Tempo juga mengaktifkan receiver HTTP 4318. Grafana melakukan query melalui port 3200. PVC 10 GiB dan retensi 72 jam. |
| Grafana | Service ClusterIP dengan admin dari Secret `grafana-admin`. Anonymous access dan sign-up dimatikan. Dashboard `rabbitlab` dimuat dari ConfigMap `rabbitlab-dashboard`. |
| vmalert | Evaluasi rule group setiap 15 detik. Rule mencakup DLQ, scrape broker, usia outbox, eskalasi pembayaran, status replika, PVC, alarm broker, dan kedaluwarsa sertifikat. `notifier.blackhole` aktif sehingga alert dapat dievaluasi tanpa kanal pengiriman eksternal. |

[Alloy](../observability/alloy.alloy) · [Dashboard](../observability/dashboard.json) · [Values telemetry](../platform/values/) · [Rule alert](../platform/values/alerts.yaml) · [Operasi observability](runbooks/10-hardening.md#5-observability).

## Backup

![Tiga CronJob menulis dump PostgreSQL, definisi RabbitMQ, dan snapshot Vault ke PVC backup-data.](diagrams/platform-backup.svg)

| CronJob | Jadwal menurut manifest | Artefak |
| --- | --- | --- |
| `backup-postgres` | `0 2 * * *` | Enam dump logis custom dengan `pg_dump -Fc --no-owner`. Skrip memeriksa katalog dengan `pg_restore -l` dan menghasilkan `SHA256SUMS`. |
| `backup-rabbit` | `30 2 * * *` | Export JSON dari API manajemen HTTPS `/api/definitions`. Cakupannya definisi broker seperti vhost, exchange, queue dan binding. Isi pesan pada queue berada di luar export. |
| `backup-vault` | `0 3 * * *` | Snapshot Raft melalui role Vault `backup-snapshot`, dengan token ServiceAccount terproyeksi audience `vault`. |

Ketiga job menulis ke `backup-data`, PVC ReadWriteOnce 10 GiB di StorageClass Retain. Masing-masing memakai `concurrencyPolicy: Forbid` untuk rangkaian job-nya sendiri. Manifest tidak mengatur `timeZone`; jadwal mengikuti zona waktu controller. Skrip membersihkan artefak lama dengan ambang tujuh hari. Backup tersimpan di storage cluster yang sama. [Manifest backup](../platform/lke/backup/backup.yaml) · [Bukti backup dan cakupan restore](runbooks/10-hardening.md#4-backup).
