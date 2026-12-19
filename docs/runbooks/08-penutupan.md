# 08 · Backup, restore dan penutupan

Gunakan zsh di root repo, kubeconfig eksplisit, UID lab dan [langkah teardown lengkap](../../RUNBOOK-LKE.md#9-tutup-lab-tanpa-meninggalkan-resource-yang-tidak-disengaja). Berhenti bila identitas atau keputusan data tidak cocok.

1. Hentikan k6/PerfTest, blokir checkout baru melalui perubahan GitOps, tunggu ready/unacked dan outbox. Catat saga nonterminal, DLQ, keputusan simpan data dan izin hapus. Koordinasikan shutdown worker agar database dump dan provider result konsisten.
2. Siapkan direktori privat di luar repo. Backup mengunduh dump PostgreSQL, definitions RabbitMQ, UID sumber dan checksum. Tambahkan LAB_BACKUP_VAULT=1 hanya dengan VAULT_ADDR/TLS yang telah diverifikasi dan token snapshot terpisah. Arsip berisi data backend dan harus dienkripsi.

   ~~~zsh
   umask 077
   export LAB_HOME="$HOME/.local/share/rabbitlab"
   export RABBITLAB_BACKUP="$LAB_HOME/backup-$(date -u +%Y%m%dT%H%M%SZ)"
   task backup -- "$RABBITLAB_BACKUP" --dry-run
   task backup -- "$RABBITLAB_BACKUP"
   task cost -- "$LAB_HOME/inventory-$(date -u +%Y%m%dT%H%M%SZ)" --dry-run
   task cost -- "$LAB_HOME/inventory-$(date -u +%Y%m%dT%H%M%SZ)"
   ~~~

   **Output ilustrasi** enam dump lulus pg_restore -l dan SHA256SUMS tersedia. Vault snapshot menyimpan KV dan Raft, tetapi kunci unseal harus ada di luar cluster. Definitions RabbitMQ berisi permission dan topology tanpa isi queue.
3. Restore ke cluster disposable lain dengan database kosong dan workload checkout belum dipasang. Set kubeconfig, endpoint, ID/UID tujuan dan guard. Dibutuhkan role migrator yang sama. Task menolak UID sumber.

   ~~~zsh
   export RABBITLAB_RESTORE_ISOLATED="$LAB_SYSTEM_UID:$LAB_NAMESPACE_UID"
   task restore -- "$RABBITLAB_BACKUP"
   ~~~

   Setelah restore, terapkan grant migration dan bandingkan jumlah order, hasil provider, saldo stok, serta outbox pending. Susun ulang topology dari Git dan verifikasi binding. Restore Vault ke cluster terisolasi hanya setelah memeriksa snapshot, versi dan prosedur recovery key. Reproses outbox/saga sebelum membuka checkout dan periksa reference provider tetap. Ukur RPO dari waktu commit terakhir yang pulih dan RTO dari awal restore sampai transaksi uji selesai.
4. Ambil inventaris akhir dengan **task cleanup -- /path/privat/baru**. Task hanya mengarsipkan bukti. Cocokkan semua ID dengan Cloud Manager. Hentikan sync Argo yang dapat membuat ulang resource, termasuk auto-sync `rabbitlab-root`, `rabbitlab-apps`, dan `rabbitlab-edge`. Hapus Gateway publik jika ada, lalu cek NodeBalancer yang terkait. Biarkan operator, CSI, webhook dan finalizer menyelesaikan CR/PVC. Jangan force-delete.
5. Cek volume Delete benar-benar hilang di provider. Catat volume Retain, status detach, biaya dan bukti backup. Hapus hanya ID yang disetujui. Cluster 776683 sekarang dimiliki Terraform: jangan hapus lewat Cloud Manager; review **terraform -chdir=infra/terraform/lke plan -destroy -var-file="$LAB_HOME/lke.tfvars" -out="$LAB_HOME/terraform/destroy.tfplan"**, tampilkan saved plan secara privat dan apply setelah persetujuan. Volume `backup-data` (Retain) dihapus manual di Cloud Manager → Volumes setelah data tidak diperlukan. Lihat [bab 02](02-terraform.md).
6. Bandingkan Linodes, Volumes, NodeBalancers, IP, backup dan Billing dengan baseline. Tutup tunnel, cabut token, hapus hosts mapping dan trust CA lab dari profil browser. Catat biaya residu dan waktu pemeriksaan ulang jika Billing tertunda. Untuk membuat ulang, pakai [bab 02](02-terraform.md) dan urutan [bab 03](03-platform.md).
