# 07 · Operasi dan diagnosis

Gunakan zsh di root repo dan `source scripts/lab-env.sh`. Verifikasi identitas sebelum membaca, lalu gunakan guard mutasi untuk perubahan yang disetujui. Simpan output tersanitasi di luar checkout.

| Gejala | Diagnosis dan bukti | Tindakan, verifikasi, rollback |
|---|---|---|
| API timeout / 403 | lab_identify, rk auth can-i list nodes, cocokkan endpoint, egress ACL | Pulihkan file khusus lab atau ACL terbatas, ulangi preflight, batalkan entri sementara setelah tes |
| Pending | rk -n rabbitlab describe pod; events, PVC binding, taint, requests dan anti-affinity | Pulihkan node atau quota attach. Tunggu schedulable, pulihkan perubahan placement jika sebaran salah |
| Webhook gagal | EndpointSlice di namespace operator, kondisi CRD dan Certificate | Pulihkan pod webhook/CA, ulangi dry-run server, pertahankan CRD saat ada CR |
| ImagePullBackOff | Describe pod dan digest spec, package public dan Secret sinkron | Pulihkan hak baca atau digest sebelumnya. Tunggu rollout, cek event |
| Vault sealed | vault status pada pod, vault operator raft list-peers pada leader | Unseal anggota dengan share. Jika kehilangan anggota, verifikasi mayoritas lalu pemulihan anggota satu per satu |
| Vault 403 | VaultAuth role, audience, TokenReview, metadata VaultStaticSecret | Pulihkan binding dari [bab 03](03-platform.md) dan cek kondisi SecretSynced |
| NGF 404 / Kong 502 | Gateway Programmed, HTTPRoute Accepted/ResolvedRefs, EndpointSlice Order, log Kong | Cek Host/SNI, prefix dan policy. Gunakan curl katalog, lalu tes 401/202. Rollback Git ke konfigurasi terakhir |
| KEDA metrics hilang | rk -n rabbitlab describe scaledobject inventory, external.metrics.k8s.io dan log KEDA | Periksa CA, hak passive declare, vhost dan fallback. Turunkan max hanya setelah kapasitas diperiksa |
| Argo drift | Root `rabbitlab-root` dan tujuh Application di `gitops/argocd/`; app/edge selfHeal otomatis, fase lain manual | Jalankan `task deploy -- <fase>` ke commit yang ditinjau; ubah definisi Application lewat `gitops/argocd/`. Replica Inventory milik HPA. Migrasi kompatibel diperlukan untuk rollback |
| Trace terputus | Cari traceparent di log Order, Inventory dan Payment. Cek Alloy dan Tempo | Cek W3C, DNS, port 4318, dan antrian exporter. Jalankan order baru dan bandingkan trace |
| `rabbitlab-nginx` 0/2 | Log agent `i/o timeout` ke Service NGF; NetworkPolicy `ngf-data-plane` | Izinkan egress ke namespace `nginx-gateway` port target 8443 lalu sync ulang `apps` |
| Audit 503 `database unavailable` | Log Postgres `permission denied for table audit_events`; `audit_runtime` hanya INSERT | Readiness check audit harus membaca tabel yang boleh diakses runtime (`outbox`), lalu deploy image Go terbaru |
| `rabbitmqctl list_queues` timeout | RabbitMQ 4.4.2 agregasi cluster-wide timeout walau queue sehat | Jalankan `list_queues --local` per pod broker atau pakai `scripts/verify-lke.sh` |
| Backup gagal / perlu cek | Job `backup-*` gagal, PVC `backup-data`, log job, CA/role Vault | Cek `platform/lke/backup/backup.yaml`, jalankan ulang Job; detail dan batasan di [bab 10](10-hardening.md) |
| Alert tidak muncul | Metrics target di VictoriaMetrics, configmap Alloy, rule vmalert | Cek scrape `prometheus.scrape.*` di Alloy dan log vmalert; daftar metrics di [bab 10](10-hardening.md) |

## Broker

~~~zsh
rk -n rabbitlab exec broker-server-0 -- rabbitmq-diagnostics alarms
rk -n rabbitlab exec broker-server-0 -- rabbitmqctl list_queues -p commerce name messages_ready messages_unacknowledged policy leader members
rk -n rabbitlab exec broker-server-0 -- rabbitmqctl list_connections name user channels state
~~~

Disk/memory alarm menahan publish. Bila backlog ready naik, bandingkan ACK rate, unacked, retry, umur outbox dan DB lock. Pulihkan ruang dengan menghentikan beban dan memperbesar PVC setelah persetujuan. Uji alarm di broker disposable dengan mengubah threshold, lalu kembalikan nilai semula. Jangan memenuhi disk LKE. Voluntary drain memeriksa PDB dan anti-affinity. Crash dapat terjadi tanpa PDB. Dua anggota quorum dapat memproses antreannya selama mayoritas sehat, tetapi anggota ketiga mungkin Pending sampai hostname ketiga kembali.

Untuk binding atau jenis queue immutable, buat queue versi baru, buat binding baru dengan CRD yang sama, pasang worker dengan dedup bisnis masih aktif, lakukan canary per tujuan, lalu drain queue lama. Rollback sebelum drain memakai queue dan binding lama. Ekspor definitions sebelum perubahan. Definitions tidak membawa isi queue.

## DLQ

Kenali penyebab dari metadata Audit, health subscriber, log retry dan policy. Buat akun redrive sementara yang hanya read pada DLQ tujuan dan write pada control exchange tujuan. Gunakan AMQPS dengan CA. Catat persetujuan, alasan, ID event dan queue. Dry-run mengambil sampel dari kepala antrean dan requeue tanpa ACK. Operasi tersebut dapat memengaruhi penanda redelivery RabbitMQ. Kehadiran pada sampel tidak menghapus pesan.

~~~zsh
set +x
read -r -s 'AMQP_REDRIVE_URL?URI AMQPS redrive: '
printf '\n'
export AMQP_REDRIVE_URL AMQP_CA_FILE="$LAB_CA_CERT"
read -r 'EVENT_ID?Event atau order UUID: '
task dlq -- --to inventory --id "$EVENT_ID" --scan 25
~~~

Setelah penyebab diperbaiki, pada cluster berizin jalankan ulang dengan LAB_REDRIVE_TARGET=inventory dan tambah **--apply --operator nama-operator --reason tiket**. CLI ACK asal setelah confirm tanpa return. Kunci inbox bisa membuat replay menjadi no-op bila efek sudah tercatat, ini diharapkan. ID baru memerlukan alasan koreksi, causation asal, peninjauan payload dan aturan migrasi. Hapus akun sementara setelah validasi. Jangan purge massal.

## Rotasi dan upgrade

1. Tambah akun transisi di Vault serta backend menggunakan permission yang sama. Sinkronkan Secret VSO dan uji auth baru memakai Pod/ServiceAccount yang sama. Ganti referensi workload dan rollout. Cek koneksi baru, tolak credential lama, lalu cabut akun lama. Bila gagal, kembali ke referensi lama selama akun itu valid.
2. Untuk CA, distribusikan bundle lama+baru terlebih dahulu, verifikasi semua klien, ganti leaf, rollout yang tidak reload, lalu hapus CA lama. Pulihkan leaf dan bundle sebelumnya jika validasi gagal. CNPG memakai CA yang dirawat operator.
3. Untuk Vault restart, cek jumlah voter dan quorum, hentikan satu pod saja pada lab yang disetujui, unseal kembali dan cek peer. Snapshot teruji terpisah dari kunci unseal.
4. Upgrade CRD/operator sebelum CR bila dokumen kompatibilitas mensyaratkan. Uji broker feature flags, plugin, image dan client sebelum mengaktifkan flag baru. Upgrade PostgreSQL minor sesuai CNPG, major lewat prosedur transfer yang diuji. Jangan downgrade data dir ketika format berubah. Roll-forward atau restore ke cluster terisolasi dengan snapshot sesuai versi.
