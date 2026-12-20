# 04 · PostgreSQL dan RabbitMQ

zsh di root repo, kubeconfig dan guard dari [bab platform](03-platform.md). Fase ini mengalokasikan PVC. Definisi Application dan digest image dibaca dari Git (`gitops/argocd/` dan `platform/lke/*/kustomization.yaml`); root Application `rabbitlab-root` dibuat sekali dengan `rk apply -f gitops/bootstrap.yaml`.

~~~zsh
source scripts/lab-env.sh
export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
export LAB_REVISION=$(git rev-parse HEAD)
# idempoten: buat AppProject + Application fase lewat root Application (jika belum di bab 03)
rk apply -f gitops/bootstrap.yaml
rk -n argocd get application rabbitlab-root -o jsonpath='{.status.sync.status} {.status.health.status}{"\n"}'
task deploy -- project --dry-run
task deploy -- project
task deploy -- access
task deploy -- state
rk -n rabbitlab get certificate,pvc,pod -o wide
rk -n rabbitlab get cluster postgres -o jsonpath='{.status.readyInstances}{"\n"}'
rk -n rabbitlab get database
rk -n rabbitlab exec broker-server-0 -- rabbitmqctl cluster_status
~~~

Setiap fase `task deploy -- <fase> --dry-run` mencetak Application/AppProject yang akan di-apply beserta langkah sync dan gerbang readiness tanpa mengubah cluster.

**Catatan 0/1 setelah root Application aktif.** `rabbitlab-apps` dan `rabbitlab-edge` memakai auto-sync, sehingga pod aplikasi bisa muncul sebelum fase `topology` dan `migrations` dijalankan. Pod akan tertahan `0/1` dengan log `ACCESS_REFUSED` (user/vhost RabbitMQ belum dibuat) atau `permission denied for database` (`scripts/migrate.sh` baru memberi `CONNECT` ke role runtime setelah migrasi). Itu normal: selesaikan blok `topology` dan `migrations` di bawah, lalu tunggu pod menjadi Ready. `postgres-3` yang masih `Init` saat PVC baru dibuat juga normal; tunggu `readyInstances` mencapai 3 sebelum menjalankan topologi/migrasi.

**Hasil run LKE 776683** tiga instance PostgreSQL CNPG (`postgres-1..3`) Ready 3/3, tiga broker RabbitMQ (`broker-server-0..2`) Ready 3/3, enam Database CNPG dibuat, dan PVC RWO 150 GiB Bound (broker 3×20 GiB, PostgreSQL 3×10 GiB, Vault 3×10 GiB, telemetry 3×10 GiB). Tunggu sebelum deklarasi queue. Cocokkan PodDisruptionBudget buatan operator. Periksa PVC RWO dan volume attach.

Catatan troubleshooting saat run pertama:

- Broker gagal startup probe (`/api/health/checks/reached-target-cluster-size` 404) karena image awal `rabbitmq:4.2.2-management` belum punya endpoint tersebut; `platform/lke/state/broker.yaml` diperbarui ke `rabbitmq:4.4.2-management` dan request/limit memori disamakan 1 Gi dengan watermark 600 MiB.
- Topology ditolak webhook `vuser.kb.io` karena Secret `amqp-*` belum berlabel `rabbitmq.com/topology-operator=true`; label ditambahkan lewat destination `VaultStaticSecret` di `scripts/render-lke.py`, lalu `task deploy -- access` dan `topology` diulang.
- Jika manifest access berubah dan Argo CD gagal dengan `dial tcp ...:8081: connection refused`, cek `argo-argocd-repo-server` (pernah Evicted karena limit ephemeral 256 Mi; kini 1Gi).
- Pada RabbitMQ 4.4.2, `rabbitmqctl list_queues` cluster-wide bisa timeout 60 detik dengan pesan `Some queue(s) are unresponsive` walau semua queue sehat; gunakan `--local` per pod broker (`broker-server-0..2`) lalu gabungkan hasilnya. `scripts/verify-lke.sh` sudah memakai cara ini.

~~~zsh
source scripts/lab-env.sh
export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
export LAB_REVISION=$(git rev-parse HEAD)
task deploy -- topology
rk -n rabbitlab exec broker-server-0 -- rabbitmqctl list_queues -p commerce name type leader members online policy messages_ready messages_unacknowledged
rk -n rabbitlab exec broker-server-0 -- rabbitmqctl list_policies -p commerce
rk -n rabbitlab exec broker-server-0 -- rabbitmqctl list_permissions -p commerce
rk -n rabbitlab exec broker-server-0 -- rabbitmq-diagnostics listeners
task deploy -- migrations
rk -n rabbitlab get job -o wide
~~~

**Hasil run LKE** seluruh CR topologi (`vhost`, `user`, `permission`, `topicpermission`, `exchange`, `queue`, `binding`, `policy`) berstatus Ready, lalu enam Job `migrate-<service>-4c254e18` Complete. Nama Job memakai sufiks 8 karakter digest image migrations agar perubahan image tidak tertahan field Job immutable; `task deploy -- migrations` memicu sync Application `rabbitlab-migrations` ke commit yang ditinjau.

Buktikan tiap queue quorum punya tiga anggota online, bukan hanya tiga pod broker Ready. Jika anggota kurang, cek disk dan node, lalu tinjau **rabbitmq-queues grow --help** pada versi aktif dan tambahkan hanya node yang sehat setelah persetujuan perubahan. Setiap policy efektif diikat ke satu nama queue. Verifikasi jalur 5671 dan HTTPS 15671 dengan trust CA dari identitas aktual. Uji publish/read yang wajib ditolak menurut [matriks izin](../architecture.md#topologi-dan-izin).

Migration Job mengambil advisory lock per database dan mengisi tabel schema_migrations. Seed Inventory memakai ON CONFLICT DO NOTHING. Migrator adalah owner. Runtime diberi akses per database dan audit reader diberi SELECT pada audit_events. PostgreSQL dan broker memakai kredensial berbeda. Untuk migrasi berikutnya, gunakan nama Job berversi atau buat Job baru yang ditinjau. Tambahkan field kompatibel, backfill dalam batch, deploy pembaca baru, dan lakukan contract setelah versi lama habis. Gunakan snapshot/restore jika rollback data tidak reversible.

Untuk memeriksa saldo dari terminal privat setelah memastikan primary, jalankan berikut.

~~~zsh
primary=$(rk -n rabbitlab get cluster postgres -o jsonpath='{.status.currentPrimary}')
rk -n rabbitlab exec "$primary" -c postgres -- psql -X -U postgres -d inventory \
  -c 'SELECT sku,on_hand,reserved,on_hand-reserved AS available FROM stock ORDER BY sku'
~~~

Backup dan restore ada di [bab 08](08-penutupan.md). Jika aplikasi gagal autentikasi, bandingkan role backend, label reload Secret, status VSO dan waktu rollout. Jangan mengekspor Secret ke bukti.
