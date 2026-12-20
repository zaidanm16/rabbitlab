# 12 · Destroy dan rebuild dari nol

Cluster 776683 sekarang dimiliki Terraform. Jangan hapus lewat Cloud Manager selama masih ada di state Terraform.

## A. Sebelum destroy

1. Hentikan port-forward, demo, k6/PerfTest, dan penulisan data.
2. Jika perlu data, salin keluar cluster: `/backup/postgres`, `/backup/rabbit`, `/backup/vault` di PVC `backup-data` (lihat [bab 10](10-hardening.md)). Data di volume ini **tidak ikut terhapus otomatis** setelah cluster dihapus karena memakai StorageClass `linode-block-storage-retain`.
3. Siapkan file lokal yang akan dipakai ulang: `~/.local/share/rabbitlab/{ca.crt,ca.key,grafana-admin.yaml,argo-repo.yaml,porkbun-api-key,porkbun-secret-key,linode-token}`. File `vault-init.json` dan `kubeconfig` lama harus diarsipkan/diganti karena cluster baru punya identitas dan Vault baru.
4. Catat `kv`/secret Vault yang perlu dipulihkan; Vault baru mulai kosong.

## B. Destroy lewat Terraform

```zsh
source scripts/lab-env.sh
export LINODE_TOKEN="$(tr -d '\n' < "$LAB_HOME/linode-token")"
terraform -chdir=infra/terraform/lke plan -destroy -var-file="$LAB_HOME/lke.tfvars" -out="$LAB_HOME/terraform/destroy.tfplan"
terraform -chdir=infra/terraform/lke show "$LAB_HOME/terraform/destroy.tfplan"
# setelah review:
terraform -chdir=infra/terraform/lke apply "$LAB_HOME/terraform/destroy.tfplan"
unset LINODE_TOKEN
terraform -chdir=infra/terraform/lke state list
```

`state list` harus kosong. Lalu di Cloud Manager:

- Pastikan **Kubernetes** `rabbitmq-lab` dan ketiga Linodes sudah hilang.
- Buka **Volumes**: volume `backup-data` (Retain) masih ada dan tetap ditagih; hapus manual setelah data tidak diperlukan. Volume PVC lain memakai `Delete` tetapi dapat tertinggal bila cluster dihapus lewat Cloud Manager; gunakan `task linode` ([bab 14](14-linode-cli.md)) untuk melihat ringkasan dan menghapus volume unattached secara bulk dengan konfirmasi.
- Pastikan tidak ada NodeBalancer/IP tambahan; cek **Billing** sampai pemakaian final tercatat.

Jangan menjalankan `task cleanup` sebagai pengganti destroy: perintah itu hanya mengarsipkan inventaris.

## C. Rebuild dengan Terraform

```zsh
source scripts/lab-env.sh
export LINODE_TOKEN="$(tr -d '\n' < "$LAB_HOME/linode-token")"
# opsional: ubah $LAB_HOME/lke.tfvars (acl_enabled=true + operator_ipv4=["IP/32"]) sebelum plan
terraform -chdir=infra/terraform/lke plan -var-file="$LAB_HOME/lke.tfvars" -out="$LAB_HOME/terraform/recreate.tfplan"
terraform -chdir=infra/terraform/lke show "$LAB_HOME/terraform/recreate.tfplan"
terraform -chdir=infra/terraform/lke apply "$LAB_HOME/terraform/recreate.tfplan"
terraform -chdir=infra/terraform/lke output
unset LINODE_TOKEN
```

Nilai saat ini: `kubernetes_minor = "1.36"`, `worker_type = "g6-dedicated-4"`, `acl_enabled = false`, `cluster_tags = []`. File `terraform.tfvars.example` dan modul mendukung `acl_enabled=true` + `operator_ipv4` untuk cluster baru.

## D. Hubungkan cluster baru

1. Unduh kubeconfig baru dari Cloud Manager → simpan ke `$HOME/.local/share/rabbitlab/kubeconfig` (mode 600, jangan timpa kubeconfig kerja).
2. Arsipkan `$LAB_HOME/cluster.env` lama dan `vault-init.json` lama, lalu tulis `cluster.env` baru:
   ```zsh
   export LAB_HOME="$HOME/.local/share/rabbitlab"
   export LAB_CONFIG="$LAB_HOME/kubeconfig"
   export LAB_CLUSTER_ID=<output cluster_id Terraform>
   export LAB_ENDPOINT="<endpoint dari output/kubeconfig>"
   export LAB_SYSTEM_UID=$(kubectl --kubeconfig="$LAB_CONFIG" get namespace kube-system -o jsonpath='{.metadata.uid}')
   source scripts/lab-env.sh
   lab_identify && echo identitas-ok
   ```
   Jangan bawa `LAB_NAMESPACE_UID` lama; nilainya diisi ulang setelah fase `base`.
3. Pastikan tiga node Ready, storageclass/CSI sehat, dan `task preflight` lulus.

## E. Bootstrap platform sampai state sekarang

Jalankan berurutan dari root repo:

```zsh
source scripts/lab-env.sh
task render-platform
task bootstrap -- base --dry-run
task bootstrap -- base
export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
export LAB_NAMESPACE_UID=$(rk get namespace rabbitlab -o jsonpath='{.metadata.uid}')
grep -q '^export LAB_NAMESPACE_UID=' "$LAB_HOME/cluster.env" ||
  printf 'export LAB_NAMESPACE_UID="%s"\n' "$LAB_NAMESPACE_UID" >> "$LAB_HOME/cluster.env"
```

Setelah `base` (Argo CD, cert-manager, webhook Porkbun siap), buat Secret Porkbun baru di namespace `cert-manager` (di luar Git):

```zsh
rk -n cert-manager create secret generic porkbun-api-credentials --dry-run=client -o yaml \
  --from-file=api-key=<(tr -d '\n' < "$LAB_HOME/porkbun-api-key") \
  --from-file=secret-key=<(tr -d '\n' < "$LAB_HOME/porkbun-secret-key") |
  rk apply --server-side --field-manager=rabbitlab-platform -f -
```

CA & Vault (ikuti [bab 03](03-platform.md) langkah 2–4; `vault-init.json` harus baru):

- Reuse `$LAB_HOME/ca.crt`/`ca.key` bila masih ada; jika tidak ada buat pasangan CA baru seperti di bab 03.
- `bash scripts/bootstrap-ca.sh`; `task bootstrap -- vault`.
- Port-forward `vault-0:18200`, inisialisasi hanya `vault-0` dengan `vault operator init ... > $LAB_HOME/vault-init.json`, unseal `vault-0`, `vault-1`, `vault-2` dengan share baru (port tunnel berbeda 18200/18201/18202).
- Jalankan `python3 scripts/vault-configure.py` lewat tunnel vault-0 memakai root token baru; skrip ini juga membuat audit device `file` dan role `backup-snapshot`.
- `task bootstrap -- controllers`.

Secret aplikasi & telemetry:

```zsh
# file lokal lama boleh dipakai ulang
rk apply --server-side --field-manager=rabbitlab-platform -f "$LAB_HOME/grafana-admin.yaml" -f "$LAB_HOME/argo-repo.yaml"
task bootstrap -- telemetry
rk -n observability rollout restart deployment/alloy deployment/alerts-victoria-metrics-alert-server
```

GitOps dan aplikasi:

```zsh
rk apply -f gitops/bootstrap.yaml
export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID" LAB_REVISION=$(git rev-parse HEAD)
task deploy -- project
task deploy -- access
task deploy -- state
task deploy -- topology
task deploy -- migrations
task deploy -- apps
rk -n rabbitlab wait --for=condition=Ready certificate/rabbitlab-edge --timeout=300s
task deploy -- edge
task verify-lke
```

`task deploy -- project` menyinkronkan root Application yang membuat AppProject dan Application fase; `rabbitlab-apps`, `rabbitlab-edge`, dan `rabbitlab-backup` memakai automated selfHeal, sedangkan access/state/topology/migrations manual. Certificate edge `lab.jai-dev.work` akan diterbitkan ulang otomatis oleh Let's Encrypt via webhook Porkbun.

## F. Verifikasi akhir

```zsh
source scripts/lab-env.sh
rk -n rabbitlab port-forward --address 127.0.0.1 svc/rabbitlab-nginx 18443:443
# terminal kedua:
curl --noproxy lab.jai-dev.work --resolve lab.jai-dev.work:18443:127.0.0.1 \
  -sS -o /dev/null -w 'HTTP %{http_code}\n' https://lab.jai-dev.work:18443/api/v1/catalog
```

- Cek `rk get certificate -A` (tidak hanya `rabbitlab-edge`, `vault` dan `broker` memakai CA internal), PDB, replica, dan `task verify-lke`.
- Backup CronJob baru berjalan sesuai jadwal; PVC backup baru kosong. Restore data dari salinan lama bila perlu mengikuti [bab 08](08-penutupan.md).
- Cluster baru punya ID/UID/endpoint baru; jangan pakai `kubeconfig`, `cluster.env`, atau `vault-init.json` lama.
