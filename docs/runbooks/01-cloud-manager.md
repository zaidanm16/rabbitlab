# 01 · Buat LKE lewat Cloud Manager

Gunakan [bagian 1–5 runbook utama](../../RUNBOOK-LKE.md#3-buat-cluster-dari-cloud-manager) untuk Billing, cluster yang sudah ada, download kubeconfig, UID, CSI, CNI dan kapasitas. Pilih Kubernetes, Create Cluster, label rabbitmq-lab, LKE standar, Jakarta, satu pool 3 Dedicated 8 GB. Cocokkan minor dengan [matriks](../compatibility.md) dan data akun. Tinjau harga dan isi CIDR egress operator di ACL sebelum konfirmasi.

Di Bash dari root repo, isi nilai dari inventaris awal dan jalankan pemeriksaan baca-saja.

~~~bash
export LAB_CONFIG="$HOME/.local/share/rabbitlab/kubeconfig"
read -r -p 'ID cluster di Cloud Manager: ' LAB_CLUSTER_ID
read -r -p 'Endpoint API yang dicatat: ' LAB_ENDPOINT
read -r -p 'UID kube-system yang dicatat: ' LAB_SYSTEM_UID
export LAB_CLUSTER_ID LAB_ENDPOINT LAB_SYSTEM_UID
task preflight
~~~

**Output ilustrasi** tiga node Ready, amd64, StorageClass linode-block-storage. Bila endpoint atau UID berbeda, perbaiki file khusus lab sebelum lanjut. Setelah interupsi ulangi pemeriksaan identitas dan kesehatan. Untuk mengakhiri penggunaan berbayar pakai [bab 08](08-penutupan.md).
