# 04 · PostgreSQL dan RabbitMQ

zsh di root repo, kubeconfig dan guard dari [bab platform](03-platform.md). Fase ini mengalokasikan PVC. Dipakai repo public `https://github.com/zaidanm16/rabbitlab.git`, commit yang telah ditinjau, dan [gitops/images.json](../../gitops/images.json).

~~~zsh
source scripts/lab-env.sh
export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
export LAB_REPO=https://github.com/zaidanm16/rabbitlab.git
export LAB_REVISION=$(git rev-parse HEAD)
export LAB_IMAGES="$PWD/gitops/images.json"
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

**Output ilustrasi** tiga instance PostgreSQL, tiga broker aktif di tiga hostname dan sertifikat broker Ready. Tunggu sebelum deklarasi queue. Cocokkan PodDisruptionBudget buatan operator. Periksa PVC RWO dan volume attach.

~~~zsh
task deploy -- topology
rk -n rabbitlab exec broker-server-0 -- rabbitmqctl list_queues -p commerce name type leader members online policy messages_ready messages_unacknowledged
rk -n rabbitlab exec broker-server-0 -- rabbitmqctl list_policies -p commerce
rk -n rabbitlab exec broker-server-0 -- rabbitmqctl list_permissions -p commerce
rk -n rabbitlab exec broker-server-0 -- rabbitmq-diagnostics listeners
task deploy -- migrations
~~~

Buktikan tiap queue quorum punya tiga anggota online, bukan hanya tiga pod broker Ready. Jika anggota kurang, cek disk dan node, lalu tinjau **rabbitmq-queues grow --help** pada versi aktif dan tambahkan hanya node yang sehat setelah persetujuan perubahan. Setiap policy efektif diikat ke satu nama queue. Verifikasi jalur 5671 dan HTTPS 15671 dengan trust CA dari identitas aktual. Uji publish/read yang wajib ditolak menurut [matriks izin](../architecture.md#topologi-dan-izin).

Migration Job mengambil advisory lock per database dan mengisi tabel schema_migrations. Seed Inventory memakai ON CONFLICT DO NOTHING. Migrator adalah owner. Runtime diberi akses per database dan audit reader diberi SELECT pada audit_events. PostgreSQL dan broker memakai kredensial berbeda. Untuk migrasi berikutnya, gunakan nama Job berversi atau buat Job baru yang ditinjau. Tambahkan field kompatibel, backfill dalam batch, deploy pembaca baru, dan lakukan contract setelah versi lama habis. Gunakan snapshot/restore jika rollback data tidak reversible.

Untuk memeriksa saldo dari terminal privat setelah memastikan primary, jalankan berikut.

~~~zsh
primary=$(rk -n rabbitlab get cluster postgres -o jsonpath='{.status.currentPrimary}')
rk -n rabbitlab exec "$primary" -c postgres -- psql -X -U postgres -d inventory \
  -c 'SELECT sku,on_hand,reserved,on_hand-reserved AS available FROM stock ORDER BY sku'
~~~

Backup dan restore ada di [bab 08](08-penutupan.md). Jika aplikasi gagal autentikasi, bandingkan role backend, label reload Secret, status VSO dan waktu rollout. Jangan mengekspor Secret ke bukti.
