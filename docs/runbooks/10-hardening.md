# 10 · Hardening, HA, backup, dan observability

Dokumen ini mencatat hardening yang diterapkan setelah bootstrap awal. Semua perubahan ada di Git: `platform/values/*`, `platform/policies/*`, `platform/lke/backup/*`, `observability/alloy.alloy`, dan `gitops/argocd/`.

## 1. HA dan PodDisruptionBudget

- Replika 2 + PDB `minAvailable: 1`: cert-manager (controller, webhook, cainjector), VSO controller, KEDA (operator, metrics server, admission webhooks), Argo CD (server, controller, repo-server), NGF controller.
- PDB khusus: `rabbitlab-nginx` (`minAvailable: 1`, topology spread hostname) via NginxProxy, broker RabbitMQ (`minAvailable: 2`) di `platform/lke/state/broker-pdb.yaml`, serta PDB observability (`victoria-metrics`, `victoria-logs`, `tempo`, `grafana`, `kube-state-metrics`, `alloy`, `alerts`) di `platform/policies/runtime.yaml`.
- Catatan: workload observability dan Redis Argo CD masih 1 replika. PDB pada singleton mencegah eviction sukarela, bukan membuatnya HA; drain node yang memuat singleton perlu penanganan manual. Untuk HA penuh diperlukan replika/arsitektur HA chart terkait.

## 2. Hardening Pod dan jaringan

- Namespace platform diberi label `pod-security.kubernetes.io/enforce=baseline`, `audit=restricted`, `warn=restricted`; diulang otomatis oleh `scripts/bootstrap.sh`.
- Manifest VSO dari chart ditambah `seccompProfile: RuntimeDefault` (pod) dan `capabilities.drop: ["ALL"]` (semua container, termasuk Job cleanup/upgrade CRD) oleh `scripts/resolve-platform.py` agar lolos audit/warn PodSecurity `restricted` tanpa warning; `task render-platform` lalu `task bootstrap -- controllers` menerapkan ulang Deployment dan Job VSO.
- Workload observability (VictoriaMetrics, VictoriaLogs, Tempo, Alloy, vmalert) memakai `securityContext` restricted lewat `platform/values/*.yaml`: `runAsNonRoot`, `allowPrivilegeEscalation: false`, `capabilities.drop: ["ALL"]`, dan `seccompProfile: RuntimeDefault`. Alloy berjalan sebagai UID 65534 dengan volume `emptyDir` di `/var/lib/alloy` agar data runtime tetap bisa ditulis saat `task bootstrap -- telemetry`.
- Egress default-deny per namespace platform (`platform/policies/platform-network.yaml`): `argocd`, `cert-manager`, `rabbitmq-system`, `cnpg-system`, `keda`, `vault-secrets-operator-system`, `nginx-gateway`. Setiap namespace hanya boleh DNS, API server (443/6443), intra-namespace, dan koneksi spesifik (cert-manager juga boleh egress DNS 53 ke nameserver eksternal untuk self-check DNS-01):
  - rabbitmq-system → rabbitlab:5671/15671
  - cnpg-system → rabbitlab:5432/8000/9187
  - keda → rabbitlab:5671
  - vault-secrets-operator-system → rabbitlab-vault:8200
- Ingress platform masih terbuka untuk kebutuhan webhook/probe; default-deny ingress menyeluruh belum diaktifkan.
- Belum diterapkan karena butuh perubahan aplikasi/protokol: mTLS klien RabbitMQ (`verify_peer`), mTLS mesh NGF (listener mesh masih HTTP polos), dan `restricted` enforce (baru audit/warn).

## 3. Vault

- Audit device `file` aktif menulis ke `/dev/stdout` (`file_path=/dev/stdout`), diaktifkan idempoten oleh `scripts/vault-configure.py`.
- Role Kubernetes `backup-snapshot` untuk ServiceAccount `backup-vault` di `rabbitlab`, policy hanya `read` pada `sys/storage/raft/snapshot`.
- Auto-unseal (KMS/transit) belum diterapkan; unseal masih manual dengan share di `$LAB_HOME/vault-init.json`.

## 4. Backup

Application `rabbitlab-backup` (`platform/lke/backup/backup.yaml`, automated selfHeal) membuat:

- PVC `backup-data` 10Gi, StorageClass `linode-block-storage-retain`.
- `backup-postgres` harian 02:00 UTC: `pg_dump -Fc` enam database memakai role migrasi + CA, `pg_restore -l`, `SHA256SUMS`, retensi 7 hari.
- `backup-rabbit` harian 02:30 UTC: export definitions via API manajemen TLS (CA `rabbitlab-trust`), validasi JSON, retensi 7 hari.
- `backup-vault` harian 03:00 UTC: login Kubernetes auth role `backup-snapshot`, `vault operator raft snapshot save`, retensi 7 hari.

Uji manual pada cluster 776683: ketiga Job selesai sukses dan file ada di `/backup/postgres/<tanggal>/*.dump`, `/backup/rabbit/definitions-*.json`, `/backup/vault/vault-*.snap`.

Batasan: backup berada di PVC cluster yang sama (belum offsite). Untuk DR produksi salin ke Linode Object Storage/S3 dengan kredensial yang dikelola di luar repo. Restore PostgreSQL tetap mengikuti [bab 08](08-penutupan.md); uji restore snapshot Vault dan definitions RabbitMQ belum dilakukan.

## 5. Observability

- `observability/alloy.alloy` men-scrape: RabbitMQ metrics HTTPS `15691` (`/metrics/per-object`) dengan CA, CNPG `9187`, cert-manager `9402`, Argo CD `8082/8083/8084`, NGF `9113`, kube-state-metrics, dan metrics aplikasi.
- NetworkPolicy `alloy` dan `postgres` di `runtime.yaml`/`render-lke.py` membuka port scrape terkait.
- Alert baru di `platform/values/alerts.yaml`: `RabbitLabBrokerReplicas`, `RabbitLabPostgresReplicas`, `RabbitLabPvcNotBound`, `RabbitLabBrokerMemoryAlarm`, `RabbitLabBrokerDiskAlarm`, `RabbitLabCertificateExpiring`.
- Metrics RabbitMQ sebelumnya tidak masuk karena scrape masih ke port plain `15692`; kini memakai TLS `15691` + CA yang dipasang di Alloy (`/etc/alloy/trust/ca.crt` dari ConfigMap `rabbitlab-trust` di namespace `observability`).
- Alloy mengumpulkan log pod dari namespace aplikasi dan platform (tanpa `rabbitlab-vault` agar audit log Vault tidak masuk penyimpanan log) serta scrape stack observability (`victoria-metrics`, `victoria-logs`, `tempo`, `vmalert`, `alloy`, `grafana`) ke VictoriaMetrics; Grafana memuat dua dashboard dari ConfigMap `rabbitlab-dashboard`: `rabbitlab` dan `rabbitlab-observability`. Vault UI diaktifkan di `/ui/`.
- Batasan: Alloy/vmalert/Grafana/VM/VL/Tempo masih 1 replika; `notifier.blackhole` belum diganti notifier nyata karena tidak ada target Alertmanager/webhook; metrics Vault/KEDA/VSO dan kubelet/node belum di-scrape.

## 6. Argo CD dan akses

- `configs.rbac.policy.default: role:readonly` untuk pengguna terautentikasi; admin lokal masih memakai secret chart.
- SSO/OIDC belum dikonfigurasi (butuh IdP dan kredensial di luar repo); rotasi password admin dan SSO perlu ditambahkan untuk produksi.

## 7. TLS publik edge

Edge `lab.jai-dev.work` memakai Let's Encrypt DNS-01 via chart `cert-manager-webhook-porkbun` (18 paket upstream total) dan `ClusterIssuer` ACME staging/production; detail di [bab 11](11-tls-dns01.md). Sertifikat internal Vault/RabbitMQ tetap memakai `rabbitlab-ca`.

## 8. Test hook Helm

`scripts/resolve-platform.py` memanggil `helm template ... --skip-tests` sehingga pod test hook (`*-test`, mis. `vso-vault-secrets-operator-test`, `grafana-test`, `vault-server-test`) tidak lagi ikut dirender/di-apply. Hook Job yang memang diperlukan (mis. cert-manager startupapicheck, VSO upgrade-crds) tetap dirender; `scripts/bootstrap.sh` menghapus Job dengan nama sama sebelum apply agar re-run tidak gagal karena field immutable. Pod test lama sudah dihapus dari cluster.
