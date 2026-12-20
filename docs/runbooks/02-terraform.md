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

Apply hanya setelah review plan dan persetujuan biaya.

## Hubungkan kubeconfig cluster baru

Terraform hanya membuat cluster; kubeconfig tidak ditulis ke state. Setelah apply (atau setelah membuat cluster di Cloud Manager), siapkan akses workstation. Langkah rebuild lengkap ada di [bab 12 bagian D](12-destroy-rebuild.md#d-hubungkan-cluster-baru).

1. Unduh kubeconfig dari Cloud Manager → detail cluster → **Download kubeconfig**, atau ambil lewat API Linode (isi cluster baru menggantikan `<ID>`):

   ~~~zsh
   umask 077
   export LAB_HOME="$HOME/.local/share/rabbitlab"
   export LINODE_TOKEN="$(tr -d '\n' < "$LAB_HOME/linode-token")"
   curl -fsS -H "Authorization: Bearer $LINODE_TOKEN" \
     "https://api.linode.com/v4/lke/clusters/<ID>/kubeconfig" |
     python3 -c 'import base64,json,sys; print(base64.b64decode(json.load(sys.stdin)["kubeconfig"]).decode(), end="")' \
     > "$LAB_HOME/kubeconfig.new"
   unset LINODE_TOKEN
   chmod 600 "$LAB_HOME/kubeconfig.new"
   ~~~

2. Arsipkan kubeconfig, `cluster.env`, dan `vault-init.json` lama (jangan dipakai ulang untuk cluster baru), lalu verifikasi kubeconfig baru menunjuk endpoint cluster baru:

   ~~~zsh
   stamp=$(date +%Y%m%d-%H%M%S)
   mkdir -p "$LAB_HOME/archive/$stamp"
   mv "$LAB_HOME/kubeconfig" "$LAB_HOME/cluster.env" "$LAB_HOME/vault-init.json" "$LAB_HOME/archive/$stamp/" 2>/dev/null || true
   mv "$LAB_HOME/kubeconfig.new" "$LAB_HOME/kubeconfig"
   KUBECONFIG="$LAB_HOME/kubeconfig" kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}{"\n"}'
   ~~~

3. Tulis `cluster.env` baru. Jangan membawa `LAB_NAMESPACE_UID` lama; nilai itu diisi setelah fase `base` membuat namespace `rabbitlab`.

   ~~~zsh
   export LAB_CONFIG="$LAB_HOME/kubeconfig"
   export LAB_ENDPOINT="$(kubectl --kubeconfig="$LAB_CONFIG" config view --minify -o jsonpath='{.clusters[0].cluster.server}')"
   export LAB_CLUSTER_ID=$(terraform -chdir=infra/terraform/lke output -raw cluster_id)
   export LAB_SYSTEM_UID=$(kubectl --kubeconfig="$LAB_CONFIG" get namespace kube-system -o jsonpath='{.metadata.uid}')
   printf 'export LAB_ENDPOINT="%s"\nexport LAB_CLUSTER_ID=%s\nexport LAB_SYSTEM_UID="%s"\n' \
     "$LAB_ENDPOINT" "$LAB_CLUSTER_ID" "$LAB_SYSTEM_UID" > "$LAB_HOME/cluster.env"
   chmod 600 "$LAB_HOME/cluster.env"
   source scripts/lab-env.sh
   lab_identify && echo identitas-ok
   rk get nodes -o wide
   ~~~

Jika cluster dibuat manual di Cloud Manager, ganti `terraform ... output` dengan ID numerik dari halaman cluster. Setelah `lab_identify` lulus, lanjut ke [bab 03](03-platform.md) atau [bab 12 bagian E](12-destroy-rebuild.md#e-bootstrap-platform-sampai-state-sekarang).

Untuk destroy:

~~~zsh
export LINODE_TOKEN="$(tr -d '\n' < "$LAB_HOME/linode-token")"
terraform -chdir=infra/terraform/lke plan -destroy -var-file="$LAB_HOME/lke.tfvars" -out="$LAB_HOME/terraform/destroy.tfplan"
terraform -chdir=infra/terraform/lke show "$LAB_HOME/terraform/destroy.tfplan"
terraform -chdir=infra/terraform/lke apply "$LAB_HOME/terraform/destroy.tfplan"
unset LINODE_TOKEN
~~~

Setelah destroy, hapus volume Retain `backup-data` di Cloud Manager → Volumes, verifikasi Linodes/Volumes/NodeBalancers kosong, dan hentikan billing. Jika nanti membuat cluster baru lewat Terraform, state sudah bersih; siapkan `lke.tfvars` baru (opsional aktifkan ACL dengan IP saat itu), lalu `plan`/`apply`. Urutan lengkap destroy lalu rebuild ada di [bab 12](12-destroy-rebuild.md).
