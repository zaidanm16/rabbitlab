# 02 · Buat ulang atau adopsi dengan Terraform

Gunakan [modul LKE](../../infra/terraform/lke) dengan satu pemilik state. Terraform 1.14.7 tersedia di `~/.local/share/rabbitlab/bin/terraform` (checksum diverifikasi); provider Linode dikunci `4.11.0`. Modul hanya mengelola `linode_lke_cluster.rabbitlab` (cluster + satu pool 3 worker); PVC/Volume, NodeBalancer, dan resource Kubernetes tidak dikelola Terraform.

## Keputusan untuk cluster 776683

Cluster 776683 **sudah di-import ke Terraform** dan sekarang dimiliki Terraform. `terraform plan` dengan konfigurasi saat ini menghasilkan **No changes** (`acl_enabled = false`, `cluster_tags = []`, `worker_type = g6-dedicated-4`, `kubernetes_minor = 1.36`). Konsekuensinya:

- **Jangan hapus lewat Cloud Manager.** Destroy harus lewat Terraform (`terraform plan -destroy` lalu `apply`).
- Jika terpaksa dihapus lewat Cloud Manager, jalankan `terraform state rm linode_lke_cluster.rabbitlab` sebelum memakai Terraform lagi agar Terraform tidak mencoba recreate dari state basi.
- Volume `backup-data` memakai StorageClass `linode-block-storage-retain` dan tidak dikelola Terraform; setelah destroy hapus manual di Cloud Manager → Volumes agar billing bersih.

## File privat

- `$LAB_HOME/linode-token` — token API sementara, scope LKE read/write.
- `$LAB_HOME/terraform/terraform.tfbackend` — `path = "/home/jei/.local/share/rabbitlab/terraform/rabbitlab.tfstate"`.
- `$LAB_HOME/lke.tfvars` — nilai aktual (lihat di bawah), izin 600.

~~~zsh
export LAB_HOME="$HOME/.local/share/rabbitlab"
export PATH="$LAB_HOME/bin:$PATH"
# lke.tfvars saat ini:
# kubernetes_minor = "1.36"
# worker_type      = "g6-dedicated-4"
# acl_enabled      = false
# operator_ipv4    = []
# operator_ipv6    = []
# cluster_tags     = []
~~~

SKU Dedicated 8 GB Jakarta yang terverifikasi di katalog adalah `g6-dedicated-4` (4 vCPU, 8 GB, US$0,13/jam). Modul menerima pola `g[0-9]+-dedicated-[0-9]+`; bila memakai ACL, set `acl_enabled = true` dan isi `operator_ipv4` dengan IP publik `/32` (precondition menolak daftar kosong saat ACL aktif).

## Perintah

~~~zsh
export LINODE_TOKEN="$(tr -d '\n' < "$LAB_HOME/linode-token")"
terraform -chdir=infra/terraform/lke init -backend-config="$LAB_HOME/terraform/terraform.tfbackend" -lockfile=readonly
terraform -chdir=infra/terraform/lke validate
terraform -chdir=infra/terraform/lke plan -var-file="$LAB_HOME/lke.tfvars" -out="$LAB_HOME/terraform/lke.tfplan"
terraform -chdir=infra/terraform/lke show "$LAB_HOME/terraform/lke.tfplan"
unset LINODE_TOKEN
~~~

Apply hanya setelah review plan dan persetujuan biaya. Untuk destroy:

~~~zsh
export LINODE_TOKEN="$(tr -d '\n' < "$LAB_HOME/linode-token")"
terraform -chdir=infra/terraform/lke plan -destroy -var-file="$LAB_HOME/lke.tfvars" -out="$LAB_HOME/terraform/destroy.tfplan"
terraform -chdir=infra/terraform/lke show "$LAB_HOME/terraform/destroy.tfplan"
terraform -chdir=infra/terraform/lke apply "$LAB_HOME/terraform/destroy.tfplan"
unset LINODE_TOKEN
~~~

Setelah destroy, hapus volume Retain `backup-data` di Cloud Manager → Volumes, verifikasi Linodes/Volumes/NodeBalancers kosong, dan hentikan billing. Jika nanti membuat cluster baru lewat Terraform, state sudah bersih; siapkan `lke.tfvars` baru (opsional aktifkan ACL dengan IP saat itu), lalu `plan`/`apply`. Urutan lengkap destroy lalu rebuild ada di [bab 12](12-destroy-rebuild.md).
