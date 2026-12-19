# 00 · Persiapan

Siapkan WSL Arch, repo GitHub (public) dan akses baca GHCR. Mulai di root repo. Jalankan semua perintah di zsh dari root repo. Simpan file kubeconfig, token, state, dan arsip di luar checkout.

1. Siapkan Bash (dipakai skrip repo), curl, jq, Git, OpenSSL, Python, uv, Docker, kubectl, Helm, Node, Go, Rust, Task dan Terraform. Cocokkan pin di [matriks](../compatibility.md). Pasang paket Arch setelah sinkronisasi penuh.
2. Bandingkan checksum atau tanda tangan publisher untuk arsip [Task](https://github.com/go-task/task/releases), [Helm](https://github.com/helm/helm/releases) dan [Terraform](https://releases.hashicorp.com/terraform/1.14.7/). Contoh cek SHA Terraform ada di [pipeline](../../.github/workflows/check.yml).
3. Lihat Billing, SKU Dedicated 8 GB Jakarta, IP, dan quota storage. [Runbook biaya](../../RUNBOOK-LKE.md#1-tentukan-kondisi-awal) memuat ilustrasi 6, 12, 24, dan 48 jam. Harga aktual dipilih dari akun.
4. Jalankan latihan berikut sebelum provisioning.

~~~zsh
task preflight
task verify
task render-platform
task test
~~~

Saat memperbarui pin upstream, jalankan `task resolve` lalu `task render-platform`; cek ulang chart deprecated dan digest di `platform/upstream.lock.json`. Fase `task bootstrap -- <fase> --dry-run` dan `task deploy -- <fase> --dry-run` menampilkan rencana tanpa mengubah cluster.

**Output ilustrasi** stok 10 → 8 pada sukses. Jika render gagal, perbaiki versi atau koneksi, ulangi langkah itu. Satu container lokal RabbitMQ cukup untuk consistency test dan tidak mewakili quorum 3 broker. Lanjutkan ke [Cloud Manager](01-cloud-manager.md).
