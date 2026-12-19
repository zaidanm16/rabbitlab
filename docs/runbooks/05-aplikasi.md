# 05 · Penerapan aplikasi dan akses privat

Repo dan package GHCR bersifat public. Workflow [PR](../../.github/workflows/check.yml) tidak memublikasikan paket. Workflow [rilis](../../.github/workflows/release.yml) dipicu manual dari main yang ditinjau. Pipeline membangun linux/amd64, membuat SBOM dan provenance, memindai OCI, lalu mendorong artefak yang sama dengan tag commit. Simpan digest tiap kelompok dari ringkasan rilis dalam JSON seperti [contoh](../../gitops/images.json.example). Review promosi lewat PR dan simpan digest lama untuk rollback. Node mengemas Order dan Notification, Go mengemas Inventory dan Audit, Rust mengemas Payment dan Provider. Konsumsi commit yang sama untuk perubahan bersama atau kontrak. Periksa kompatibilitas saat hanya satu kelompok diubah.

Dari zsh di root repo setelah [migrasi](04-data.md).

~~~zsh
source scripts/lab-env.sh
export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
export LAB_REPO=https://github.com/zaidanm16/rabbitlab.git
export LAB_REVISION=$(git rev-parse HEAD)
export LAB_IMAGES="$PWD/gitops/images.json"
lab_identify
task deploy -- apps --dry-run
task deploy -- apps
task deploy -- edge --dry-run
task deploy -- edge
task verify-lke
rk -n rabbitlab get deployment,pod,gateway,httproute,svc -o wide
~~~

Jika ImagePullBackOff, periksa nama package public GHCR, digest di Deployment, dan event pod. Pulihkan pin sebelumnya di PR bila migrasi masih kompatibel. Jangan tampilkan isi Secret. Tunggu health endpoint, cek checkout, dan korelasi order sampai audit serta trace.

Terminal pertama membuka tunnel ke **Service data plane NGF** yang memiliki port 443. Verifikasi nama aktual dan jenisnya. Pakai hostname rabbitlab.test di hosts Windows/WSL dan trust CA publik lab dari fingerprint yang disetujui. Hapus mapping dan trust setelah demo. Tunnel tidak membuka port broker atau Kong Admin.

~~~zsh
source scripts/lab-env.sh
lab_identify
read -r 'NGF_SERVICE?Nama Service data plane NGF di namespace rabbitlab: '
rk -n rabbitlab get svc "$NGF_SERVICE" -o json |
  jq -e '.spec.type=="ClusterIP" and any(.spec.ports[]; .port==443)'
rk -n rabbitlab port-forward --address 127.0.0.1 "svc/$NGF_SERVICE" 8443:443
~~~

Terminal kedua.

~~~zsh
curl --noproxy rabbitlab.test --resolve rabbitlab.test:8443:127.0.0.1 --cacert "$LAB_CA_CERT" \
  --fail-with-body -sS https://rabbitlab.test:8443/api/v1/catalog | jq -e 'length==3'
~~~

**Output ilustrasi** true. Cek **/api/v1/orders** tanpa sesi menghasilkan HTTP 401 dan JSON. Cek path UI langsung **/pesanan**. Beda 404 dari Kong dan React dengan content type serta log request ID. Cek 429 lewat load test berizin dengan batas waktu. Gunakan [demo](06-pengujian.md#demo-1520-menit) dan [bukti lokal](../../evidence/local/README.md) untuk perbandingan.
