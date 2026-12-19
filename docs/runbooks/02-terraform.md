# 02 · Buat ulang atau adopsi dengan Terraform

Gunakan [modul LKE](../../infra/terraform/lke) dengan satu pemilik state. Pilih backend yang terenkripsi dengan locking atau disk lokal privat yang dicadangkan. State dan plan menyimpan data sensitif. [Runbook utama](../../RUNBOOK-LKE.md#7-membuat-ulang-dengan-terraform) mendokumentasikan cabang import dan review biaya. Cluster 776683 dibuat manual lewat Cloud Manager, jadi jalur Terraform ini belum dipakai untuknya.

~~~zsh
umask 077
export LAB_HOME="$HOME/.local/share/rabbitlab"
install -d -m 700 "$LAB_HOME"
terraform -chdir=infra/terraform/lke fmt -check
terraform -chdir=infra/terraform/lke init -lockfile=readonly
terraform -chdir=infra/terraform/lke validate
cp -n infra/terraform/lke/terraform.tfvars.example "$LAB_HOME/lke.tfvars"
${EDITOR:-vi} "$LAB_HOME/lke.tfvars"
set +x
read -r -s 'LINODE_TOKEN?Token Linode sementara: '
printf '\n'
export LINODE_TOKEN
~~~

Untuk adopsi saja, jalankan **terraform -chdir=infra/terraform/lke import -var-file="$LAB_HOME/lke.tfvars" linode_lke_cluster.rabbitlab "$LAB_CLUSTER_ID"**. Lalu untuk kedua jalur lakukan review berikut.

~~~zsh
terraform -chdir=infra/terraform/lke plan -var-file="$LAB_HOME/lke.tfvars" -out="$LAB_HOME/lke.tfplan"
terraform -chdir=infra/terraform/lke show "$LAB_HOME/lke.tfplan"
~~~

**Output ilustrasi** import yang sesuai menghasilkan No changes. Jika plan mengganti cluster, menambah pool atau mengaktifkan HA, sesuaikan input. Apply manual setelah izin biaya dengan **terraform -chdir=infra/terraform/lke apply "$LAB_HOME/lke.tfplan"**. Jalankan plan kedua, periksa identitas melalui [bab 01](01-cloud-manager.md), lalu cabut token sementara dan **unset LINODE_TOKEN**. Destroy hanya setelah prosedur [penutupan](08-penutupan.md).
