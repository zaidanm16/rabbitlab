# 01 · Buat LKE lewat Cloud Manager

Gunakan [bagian 1–5 runbook utama](../../RUNBOOK-LKE.md#3-buat-cluster-dari-cloud-manager) untuk Billing, cluster yang sudah ada, download kubeconfig, UID, CSI, CNI dan kapasitas. Pilih Kubernetes, Create Cluster, label rabbitmq-lab, LKE standar, Jakarta, satu pool 3 Dedicated 8 GB. Cocokkan minor dengan [matriks](../compatibility.md) dan data akun. Tinjau harga dan isi CIDR egress operator di ACL sebelum konfirmasi.

Di zsh dari root repo, simpan nilai dari inventaris awal ke `$LAB_HOME/cluster.env`, lalu jalankan pemeriksaan baca-saja.

~~~zsh
export LAB_HOME="$HOME/.local/share/rabbitlab"
install -d -m 700 "$LAB_HOME"
read -r 'LAB_CLUSTER_ID?ID cluster di Cloud Manager: '
read -r 'LAB_ENDPOINT?Endpoint API yang dicatat: '
read -r 'LAB_SYSTEM_UID?UID kube-system yang dicatat: '
umask 077
cat > "$LAB_HOME/cluster.env" <<EOF
export LAB_CLUSTER_ID="$LAB_CLUSTER_ID"
export LAB_ENDPOINT="$LAB_ENDPOINT"
export LAB_SYSTEM_UID="$LAB_SYSTEM_UID"
EOF
chmod 600 "$LAB_HOME/cluster.env"
source scripts/lab-env.sh
lab_identify && echo identitas-ok
task preflight
~~~

**Output ilustrasi** tiga node Ready, amd64, StorageClass linode-block-storage. Bila endpoint atau UID berbeda, perbaiki file khusus lab sebelum lanjut. Setelah interupsi ulangi pemeriksaan identitas dan kesehatan. Untuk mengakhiri penggunaan berbayar pakai [bab 08](08-penutupan.md).
