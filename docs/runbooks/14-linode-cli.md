# 14 · CLI interaktif resource Linode

Script `scripts/linode-cli.py` (stdlib Python, tanpa dependency) membaca token dari `LINODE_TOKEN` atau `~/.local/share/rabbitlab/linode-token` dan memanggil API Linode v4.

## Menjalankan

```zsh
source scripts/lab-env.sh
task linode
```

Read-only tanpa masuk menu:

```zsh
task linode -- --summary
```

Token perlu akses baca LKE/Linodes/Volumes/NodeBalancers/Account dan akses hapus volume bila memakai menu hapus.

## Mode interaktif fzf

Jika `fzf` terpasang dan dijalankan di terminal, menu aksi dan pemilihan volume memakai fzf:

- Aksi dipilih lewat fzf (`Aksi>`): Ringkasan, Daftar resource, Pilih & hapus volume Unattached (multi-select), Hapus semua volume Unattached kecuali/termasuk backup-data, Keluar.
- Pada multi-select volume: `TAB` pilih banyak, `Ctrl-A` pilih semua, `Ctrl-D` lepas semua, `Enter` lanjut, `Esc` batal. Setiap baris menampilkan ID, label, ukuran, status, dan penanda `[BACKUP-DATA Retain]` bila volume backup.
- Setelah memilih, daftar volume + total GiB + estimasi penghematan ditampilkan dan konfirmasi tetap wajib diketik: `DELETE`, atau `DELETE-BACKUP` jika volume backup terpilih.
- Jika `fzf` tidak ada atau stdin bukan terminal, fallback otomatis ke menu angka (`1-5/r/q`) dengan perilaku yang sama.

## Menu fallback

1. **Ringkasan resource + billing** — jumlah cluster, Linode, NodeBalancer, volume (total GiB + estimasi biaya ID Jakarta $0,12/GiB/bulan), daftar volume, serta `balance`/`balance_uninvoiced` bila token punya akses account.
2. **Daftar semua resource** — ringkasan detail cluster/Linode/volume/NodeBalancer.
3. **Hapus volume Unattached KECUALI backup-data** — bulk delete untuk volume `status=active` dan tanpa `linode_id`, melewati volume backup (`pvc-160f34c9ac94458c` / ID `19894774`). Konfirmasi wajib ketik `DELETE`.
4. **Hapus volume Unattached pilih ID** — masukkan ID dipisah koma; jika memilih volume backup, konfirmasi wajib `DELETE-BACKUP`.
5. **Hapus volume Unattached TERMASUK backup-data** — konfirmasi wajib `DELETE-BACKUP`.
6. `r` refresh data, `q` keluar.

Setiap penghapusan menampilkan daftar volume, total GiB, dan estimasi penghematan bulanan sebelum meminta konfirmasi. Script hanya menghapus volume; cluster, Linode, dan NodeBalancer tidak dihapus oleh CLI ini (gunakan Terraform untuk cluster; Cloud Manager untuk resource lain).

## Catatan backup

Volume `pvc-160f34c9ac94458c` (ID `19894774`) adalah `backup-data` berisi dump PostgreSQL, definitions RabbitMQ, dan snapshot Vault. Konstanta penanda backup ada di bagian atas `scripts/linode-cli.py` (`BACKUP_VOLUME_ID`, `BACKUP_VOLUME_LABEL`); perbarui bila membuat cluster baru dengan volume backup baru. Pastikan data sudah disalin keluar sebelum memakai menu yang menghapus backup.
