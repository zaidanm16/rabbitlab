# RabbitLab · Menyiapkan dan menutup LKE

**Jalur utama melalui Cloud Manager.** Panduan ini meliputi pemilihan cluster, akses privat, Terraform dan penutupan. Lihat [bootstrap platform](docs/runbooks/03-platform.md), [data](docs/runbooks/04-data.md), [aplikasi](docs/runbooks/05-aplikasi.md), [tes](docs/runbooks/06-pengujian.md), dan [pemulihan](docs/runbooks/08-penutupan.md). Cluster LKE `rabbitmq-lab` (ID 776683, tiga worker Dedicated 8 GB Jakarta, Kubernetes 1.36.8) sudah dibuat dan kini di-import ke Terraform; bootstrap platform (base, CA, Vault, controllers, telemetry), fase data (state CNPG/RabbitMQ, topology, migrasi), aplikasi, edge, mesh NGF, hardening, backup, dan TLS Let's Encrypt DNS-01 untuk `lab.jai-dev.work` selesai; `task verify-lke` lulus dan transaksi uji lewat tunnel HTTPS mencapai `COMPLETED`. Destroy cluster harus lewat Terraform, bukan Cloud Manager. Uji presenter/binding/ACL lengkap, gangguan quorum/drain/rotasi, dan penutupan belum dijalankan.

**Kapan mulai membayar.** Siapkan repo, versi, estimasi storage, image dan pengujian lokal sebelum membuat cluster. Waktu yang dipakai untuk debugging di cloud ikut mengurangi kredit. Langkah pemeriksaan di WSL di bawah bersifat baca-saja terhadap cluster. Klik pembuatan atau penghapusan di Cloud Manager dan apply Terraform mengubah resource nyata.

| Kapan digunakan | Bagian | Kebutuhan |
|---|---|---|
| Sebelum menyalakan cluster | 1–2 | Akses Cloud Manager, terminal WSL dan estimasi waktu |
| Provisioning dan akses | 3–5 | Cluster manual atau cluster yang sudah ada |
| Ketika aplikasi sudah terpasang | 6 | Gateway, sertifikat dan HTTPRoute dari repo RabbitLab |
| Sesi baru atau adopsi cluster | 7 | Modul Terraform dari repo RabbitLab |
| Saat bermasalah atau menutup lab | 8–9 | Inventaris resource dan keputusan penyimpanan data |

## 1. Tentukan kondisi awal

1. Buka [Cloud Manager](https://cloud.linode.com/) di akun yang memiliki kredit. Periksa akun aktif dan MFA. Buka **Kubernetes**, cari label `rabbitmq-lab` dan periksa region serta ID.
2. Jika sudah ada, pilih detail cluster tersebut. Cocokkan worker dan akses, periksa anggaran, lakukan persiapan terminal di bagian 2, lalu lewati pembuatan pada bagian 3. Jangan membuat cluster baru hanya karena kubeconfig lokal hilang. Jika beberapa entri tampak serupa, gunakan ID cluster dan identitas worker.
3. Jika belum ada, periksa **Administration → Billing**. Catat nominal kredit yang masih berlaku, tanggal dan zona waktu kedaluwarsa, pemakaian yang sudah terakumulasi serta layanan yang dicakup promosi. Saldo pada screenshot lama mungkin sudah berubah. Bila ragu, cek syarat promo pada akun sebelum membuat resource.
4. Simpan inventaris awal Linodes, Kubernetes, Volumes dan NodeBalancers. Catat juga layanan lain yang memang sudah ada, supaya proses cleanup tidak menyentuhnya. Catat jam mulai, target selesai dan waktu cadangan untuk backup serta penghapusan. Pengingat biaya tidak otomatis menghentikan layanan.

### Estimasi kerja satu hari

Harga pada screenshot pemilihan worker adalah US$0,13 per jam untuk satu Dedicated 8 GB. Tiga worker berarti US$0,39 per jam selama semuanya tertagih. Tampilan US$259,20 per bulan adalah total tiga angka bulanan yang muncul pada layar itu. Gunakan harga yang berlaku di akun saat membuat cluster.

| Jam tertagih per worker | Tiga worker | Sisa aritmetis dari US$100 |
|---:|---:|---:|
| 6 | US$2,34 | US$97,66 |
| 12 | US$4,68 | US$95,32 |
| 24 | US$9,36 | US$90,64 |
| 48 | US$18,72 | US$81,28 |

Asumsi simulasi adalah kredit masih utuh dan seluruh compute memenuhi syarat. Hitung tiap layanan menurut jam tertagih masing-masing, termasuk pembulatan dan biaya yang masih terakumulasi saat teardown. Misalnya, jika ketiga worker masuk jam ke-25, ilustrasi compute menjadi US$9,75. Tambahkan biaya volume, transfer berlebih, IP berbayar, add-on, backup dan pajak jika berlaku. Cek [penagihan Akamai](https://techdocs.akamai.com/cloud-computing/docs/understanding-how-billing-works) dan [FAQ biaya](https://techdocs.akamai.com/cloud-computing/docs/billing-faqs).

Disk lokal 160 GB per worker dipakai OS, image dan data sementara. Jangan menghitungnya sebagai pool PVC. Untuk contoh anggaran awal, tiga broker × 20 GiB, tiga instance PostgreSQL × 10 GiB, tiga anggota Vault × 10 GiB dan tiga volume telemetry × 10 GiB menghasilkan 12 PVC dengan total permintaan 150 GiB. Ditambah PVC backup 10 GiB (StorageClass retain) dari `platform/lke/backup/backup.yaml`, total permintaan menjadi 160 GiB pada 13 PVC. Cocokkan hasil render, quota dan harga volume. Tambahkan WAL terpisah atau volume cadangan bila diaktifkan. Verifikasi satuan tagihan, minimum per volume, limit attach dan [tarif region](https://techdocs.akamai.com/linode-api/reference/get-volume-types).

**Keputusan lanjut.** Jika dana setelah memperhitungkan semua biaya, sisa masa promo, kapasitas region atau kuota belum cukup, tunda provisioning. Selesaikan build dan tes lokal terlebih dahulu.

## 2. Persiapan di WSL Arch Linux

Gunakan terminal WSL baru agar shell kerja tetap terpisah. Semua blok berikut ditulis untuk zsh. Skrip repo di `scripts/*.sh` tetap dijalankan lewat `task` atau `bash scripts/...` sesuai shebang-nya. Jika sebuah pemeriksaan gagal, selesaikan penyebabnya sebelum melanjutkan.

```zsh
umask 077
set -o pipefail
export LAB_HOME="$HOME/.local/share/rabbitlab"
install -d -m 700 "$LAB_HOME" "$LAB_HOME/evidence"
for tool in bash curl jq kubectl helm git openssl; do
  command -v "$tool" || printf 'Belum tersedia %s\n' "$tool"
done
```

Jika paket dasar belum ada dan database paket sistem sudah mutakhir, jalankan perintah berikut di Arch WSL. Ini memasang perangkat lunak pada workstation. Tinjau transaksi pacman sebelum mengonfirmasi. Bila mirror tidak sinkron, perbarui Arch sesuai prosedur upgrade sistem penuh. Hindari partial upgrade.

```zsh
sudo pacman -S --needed bash curl jq kubectl helm git openssl
kubectl version --client --output=yaml
helm version --short
uname -m
```

Bandingkan versi client dengan [kebijakan version skew](https://kubernetes.io/releases/version-skew-policy/) dan dukungan Helm chart pilihan. Usahakan minor kubectl sama dengan API server. Bila paket Arch berada di luar rentang, gunakan [binary resmi kubectl dan verifikasi checksum](https://kubernetes.io/docs/tasks/tools/install-kubectl-linux/) di direktori khusus lab. Jangan menimpa binary milik lingkungan kerja.

### Periksa SKU dan tarif

Perintah berikut menggunakan [API publik tipe Linode](https://techdocs.akamai.com/linode-api/reference/get-linode-types). Ia tidak memerlukan token. Hasil katalog tidak menjamin stok atau kuota akun.

```zsh
curl --fail --silent --show-error --max-time 30 \
  'https://api.linode.com/v4/linode/types?page_size=500' \
  -o "$LAB_HOME/types.json" &&
jq --arg region id-cgk '
  .data[]
  | select(.vcpus == 4 and .memory == 8192)
  | (.region_prices // [] | map(select(.id == $region)) | first) as $local
  | {id, label, class, memory, vcpus, disk,
     hourly_usd: ($local.hourly // .price.hourly),
     monthly_usd: (if $local then $local.monthly else .price.monthly end),
     price_source: (if $local then $region else "default" end)}
' "$LAB_HOME/types.json"
```

Cocokkan label, CPU, RAM, disk dan harga dengan tampilan Jakarta di Cloud Manager. Catat `id` untuk Terraform. Bila ada beberapa generasi dengan ukuran sama, cocokkan seluruh baris. Bila tidak ada hasil, periksa jumlah halaman di respons API dan katalog Cloud Manager. Jangan mengganti SKU otomatis.

## 3. Buat cluster dari Cloud Manager

Buka **Kubernetes → Create Cluster**. Nama atau posisi menu dapat berubah. Panduan resmi tersedia di [Create a cluster](https://techdocs.akamai.com/cloud-computing/docs/create-a-cluster) dan [Control Plane ACLs](https://techdocs.akamai.com/cloud-computing/docs/control-plane-acls).

| Kolom | Pilihan awal | Mengapa dan apa yang diperiksa |
|---|---|---|
| Cluster Label | `rabbitmq-lab` | Memudahkan inventaris manual. Label harus unik pada akun. Simpan ID setelah provisioning. |
| Cluster Tier | LKE standar | Mendapatkan control plane terkelola untuk menguji workload. Batas layanan ini berbeda dengan Enterprise. |
| Region | ID, Jakarta `id-cgk` | Cocok dengan perkiraan harga dan lokasi pengujian. Periksa ketersediaan worker serta Block Storage di situ. |
| Kubernetes Version | Minor yang tersedia dan cocok dengan semua controller | Periksa matriks dukungan RabbitMQ, CNPG, NGF, Gateway API, Vault, VSO, KEDA dan Argo CD. Screenshot menampilkan 1.37. Pilih setelah validasi. |
| App Platform | Nonaktif bila pilihan muncul | Menghindari pemasangan otomatis komponen yang telah dikelola GitOps. |
| HA Control Plane | Nonaktif untuk simulasi awal | Fitur berbayar ini memiliki batas perubahan setelah diaktifkan. Pengujian quorum broker tetap perlu diuji tersendiri. |
| Control Plane ACL | Aktif, izinkan alamat keluar publik operator yang diperlukan | Gunakan IPv4 /32 atau IPv6 /128 yang tepat, termasuk saat memakai VPN. Alamat privat WSL umumnya berbeda. ACL yang aktif menolak sumber di luar daftar. |
| Add Node Pools | Dedicated CPU → Dedicated 8 GB, jumlah 3, klik Add satu kali | Pastikan per worker 4 vCPU dan disk lokal 160 GB. Tiga hostname membantu memisahkan broker. Tidak membuktikan tiga zona fisik. |
| Pool autoscaler | Nonaktif bila ditawarkan | Menahan jumlah worker. KEDA tetap bisa mengubah replica aplikasi dalam kapasitas itu. |
| Add-on lain | Matikan yang tidak dipilih | Tinjau biaya baru dan pemiliknya. Pertahankan fitur jaringan dan keamanan bawaan yang diperlukan LKE. |

1. Periksa kembali **Cluster Summary**. Harus terlihat satu pool berisi tiga worker. Periksa jam yang tersisa sebelum batas penggunaan. Simpan tarif aktual. Bila muncul peringatan kapasitas, jangan klik berulang. Periksa daftar cluster dan event untuk mencegah duplikasi.
2. Saat siap menanggung penggunaan, klik **Create Cluster** sekali. Catat ID dari halaman detail, nama worker, region dan waktu. Tunggu sampai pembuatan selesai. Jika provisioning berhenti sebagian, periksa juga **Linodes** dan **Volumes** sebelum mencoba ulang.
3. Pastikan akses API hanya dari egress yang direncanakan. ACL control plane terpisah dari firewall worker dan aturan akses aplikasi. Cocokkan aturan node dengan [panduan jaringan LKE](https://techdocs.akamai.com/cloud-computing/docs/lke-network-firewall-details). Jangan menutup port antar-node, jalur control plane dan webhook yang dibutuhkan.
4. Jika pindah Wi-Fi atau VPN, ubah allowlist dari detail cluster di Cloud Manager dan tunggu propagasi. Bila mungkin, uji sumber baru sebelum menghapus entri lama. Hindari membuka seluruh internet hanya untuk diagnosis.

## 4. Hubungkan workstation tanpa menyentuh kubeconfig kerja

Pada detail cluster klik **Download kubeconfig**. Alternatifnya gunakan menu tiga titik di daftar Kubernetes. Perlakukan file ini sebagai akses administratif. Gunakan folder lokal yang tidak disinkronkan. Jangan unggah file, mencetak token, atau menyalinnya ke Git.

Di WSL, masukkan path Linux untuk file yang baru diunduh. Contoh formatnya `/mnt/c/Users/jei/Downloads/rabbitmq-lab-kubeconfig.yaml`. Sesuaikan dengan nama aktual. Pastikan bagian 2 sudah menyiapkan direktori lab. Perintah berikut menyimpan salinan khusus dengan izin terbatas dan tidak mengganti file lab lama secara otomatis.

```zsh
umask 077
export LAB_HOME="$HOME/.local/share/rabbitlab"
install -d -m 700 "$LAB_HOME" "$LAB_HOME/evidence"
read -r 'DOWNLOAD_PATH?Path kubeconfig dari Download di WSL: '
export LAB_CONFIG="$LAB_HOME/kubeconfig"
if [[ ! -f "$DOWNLOAD_PATH" ]]; then
  printf 'File tidak ditemukan. Periksa path.\n' >&2
elif [[ -e "$LAB_CONFIG" ]]; then
  printf 'Sudah ada kubeconfig lab. Periksa identitasnya sebelum mengganti.\n' >&2
else
  install -m 600 -- "$DOWNLOAD_PATH" "$LAB_CONFIG"
fi
```

Jika cluster dibuat ulang, pindahkan salinan lab lama ke lokasi aman terpisah dan ulangi import. Setelah akses teruji, amankan atau hapus duplikat unduhan Windows sesuai kebutuhan. Izin Linux tidak otomatis melindungi salinan di folder Windows.

Definisikan fungsi yang selalu memakai satu file. Jangan jalankan `kubectl config use-context` pada konfigurasi global. Saat membuka terminal baru, set `LAB_HOME` dan `LAB_CONFIG` lalu ulangi blok ini (zsh menyimpan variabel dan fungsi hanya di sesi terminal itu). Di repo ini, `source scripts/lab-env.sh` memuat `LAB_HOME`, `LAB_CONFIG`, `LAB_ENDPOINT`, `LAB_CLUSTER_ID`, `LAB_SYSTEM_UID`, `LAB_NAMESPACE_UID`, fungsi `lab_*`, `rabbitlab_kubectl`, dan alias `rk` dari `$LAB_HOME/cluster.env`.

```zsh
export LAB_HOME="$HOME/.local/share/rabbitlab"
export LAB_CONFIG="$LAB_HOME/kubeconfig"
rabbitlab_kubectl() {
  [[ -s "$LAB_CONFIG" ]] || { printf 'Kubeconfig lab belum ada.\n' >&2; return 1; }
  command kubectl --kubeconfig="$LAB_CONFIG" "$@"
}
rabbitlab_kubectl config current-context
rabbitlab_kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}{"\n"}'
```

**Berhenti bila endpoint berbeda dari cluster yang dipilih.** Cocokkan dengan data dari halaman cluster atau kubeconfig yang baru diunduh. Jangan mempercayai label saja. Perintah selanjutnya mengakses API dan tidak mengubah workload.

```zsh
rabbitlab_kubectl version
rabbitlab_kubectl cluster-info
rabbitlab_kubectl auth can-i list nodes
rabbitlab_kubectl get namespace kube-system -o jsonpath='{.metadata.uid}{"\n"}'
rabbitlab_kubectl get nodes -o wide
rabbitlab_kubectl wait --for=condition=Ready node --all --timeout=5m
rabbitlab_kubectl get nodes -o json | jq -e '
  .items | length == 3 and all(.[];
    any(.status.conditions[]; .type == "Ready" and .status == "True")
    and (.spec.unschedulable != true))'
```

Hasil yang dicari adalah API merespons, izin baca tersedia dan ekspresi terakhir menghasilkan `true`. Cocokkan nama serta provider ID ketiga worker dengan halaman node pool. Simpan ID cluster, endpoint dan UID `kube-system` sebagai identitas run ini. Simpan UID namespace eksperimen setelah namespace dibuat. Cek ulang sebelum uji gangguan dan cleanup. Setelah cluster dibuat ulang, UID baru harus dicatat kembali.

Untuk operasi Helm atau tugas repo di sesi ini, teruskan file yang sama secara eksplisit, misalnya `helm list --all-namespaces --kubeconfig "$LAB_CONFIG"`. Setelah identitas terverifikasi, gunakan `export KUBECONFIG="$LAB_CONFIG"` hanya dalam sesi terminal lab supaya tool yang membaca variabel ini tidak memakai konfigurasi biasa. Periksa lagi bila suatu tool mempunyai argumen context sendiri. Tutup terminal lab setelah selesai agar variabel tersebut tidak terbawa ke sesi kerja lain.

## 5. Uji kelayakan platform sebelum bootstrap

### Worker, DNS, CNI dan penyimpanan

```zsh
rabbitlab_kubectl get nodes -o custom-columns='NODE:.metadata.name,CPU:.status.allocatable.cpu,RAM:.status.allocatable.memory,ARCH:.status.nodeInfo.architecture,PROVIDER:.spec.providerID'
rabbitlab_kubectl get pods -A -o wide
rabbitlab_kubectl get daemonsets -A
rabbitlab_kubectl get deployments -n kube-system
rabbitlab_kubectl get storageclass
rabbitlab_kubectl get csidriver
rabbitlab_kubectl get csinode -o json | jq -r '
  .items[] | .metadata.name as $node | .spec.drivers[]?
  | [$node, .name, (.allocatable.count // "cek batas di provider")] | @tsv'
rabbitlab_kubectl get apiservice
rabbitlab_kubectl get events -A --field-selector type=Warning --sort-by=.lastTimestamp
```

| Yang dilihat | Lanjut bila | Jika gagal |
|---|---|---|
| Worker | Tiga worker Ready dan schedulable, arsitektur cocok dengan image | Cek status pool, event, taint, quota dan node pressure. |
| Sistem | DNS, CNI dan CSI yang relevan sehat | Periksa log pod bermasalah dan event. Jangan memasang CNI kedua. |
| Storage | Ada kelas dinamis yang dapat dipakai dan batas attach memadai | Baca provisioner, reclaimPolicy, binding mode, quota serta region. |
| API metrics | Catat kondisi `metrics.k8s.io` bila digunakan | Pisahkan resource metrics untuk `kubectl top` dari `external.metrics.k8s.io` yang nanti disediakan KEDA. |
| Kebijakan jaringan | CNI mendukung enforcement dan uji allow/deny aplikasi lulus setelah bootstrap | Keberadaan objek NetworkPolicy saja belum membuktikan jalur ditolak. |

Untuk penyimpanan, periksa nilai efektif dengan perintah berikut.

```zsh
rabbitlab_kubectl get storageclass -o custom-columns='NAME:.metadata.name,DRIVER:.provisioner,RECLAIM:.reclaimPolicy,BINDING:.volumeBindingMode,EXPAND:.allowVolumeExpansion'
rabbitlab_kubectl get pv -o custom-columns='PV:.metadata.name,SC:.spec.storageClassName,RECLAIM:.spec.persistentVolumeReclaimPolicy,HANDLE:.spec.csi.volumeHandle'
rabbitlab_kubectl get volumeattachment
```

Pada konfigurasi Linode yang lazim, `linode-block-storage` menggunakan Delete dan `linode-block-storage-retain` menggunakan Retain. Periksa kebijakan pada PV aktual sebelum penghapusan. Untuk dataset sintetis yang bisa dibuang, Delete dapat menyederhanakan cleanup. Untuk bukti yang harus dipulihkan, lakukan backup terpisah. Retain dapat menyisakan volume tertagih dan tidak menggantikan backup.

Pada plan 8 GB, [dokumentasi Block Storage](https://techdocs.akamai.com/cloud-computing/docs/block-storage) menyebut batas nominal delapan attachment per Linode dan ukuran minimum 10 GB per volume. Verifikasi kembali limit aktual provider dan driver. Periksa distribusi per node termasuk lonjakan ketika failover. Satu PVC per anggota stateful mencegah beberapa broker memakai direktori data yang sama.

### Cek ruang untuk stack lengkap

1. Ambil CPU dan RAM **allocatable** per node. Bandingkan dengan requests yang sudah dialokasikan melalui `rabbitlab_kubectl describe nodes`. Periksa init container, DaemonSet, sidecar dan overhead. Jangan mengurangi reservasi sistem dua kali.
2. Tambahkan semua requests hasil render, termasuk controller, database, Vault, dashboard, telemetry, pod saat rolling update dan jumlah worker maksimum dari KEDA. Hitung CPU, RAM dan disk sementara masing-masing. Pastikan setiap pod bisa masuk ke satu worker yang diizinkan.
3. Buat tabel kedua dengan satu worker hilang. Untuk broker dengan anti-affinity ketat, dua broker dapat mempertahankan mayoritas jika queue benar-benar memiliki tiga anggota sehat sebelumnya. Replika ketiga mungkin Pending sampai hostname ketiga kembali. Periksa juga PostgreSQL dan Vault, yang memiliki mekanisme pemulihan sendiri.
4. Jika tidak muat, ukur beban dan cari penyesuaian pada retensi, konkurensi, replica aplikasi atau batas scale-out. Jangan menghilangkan observability dan Vault dari hasil akhir atau mengubah pool tanpa menghitung anggaran baru.

Pemeriksaan ini menunjukkan kesiapan dasar. Uji DNS dari pod, provisioning dan reattach PVC, enforcement NetworkPolicy, serta jalur webhook memerlukan workload uji yang akan dibuat oleh repo. Klasifikasikan sebagai belum diuji sampai benar-benar dijalankan.

## 6. Akses aplikasi setelah deployment

Bagian ini berlaku saat manifest GitOps sudah terpasang. Pastikan service yang dituju adalah **data plane NGF** yang terkait dengan Gateway. Gunakan nama aktual hasil rekonsiliasi. Jangan mem-forward controller NGF, Kong Admin atau broker.

```zsh
rabbitlab_kubectl get gatewayclasses
rabbitlab_kubectl get gateways.gateway.networking.k8s.io -A
rabbitlab_kubectl get httproutes.gateway.networking.k8s.io -A
rabbitlab_kubectl get svc -A -o wide
rabbitlab_kubectl get svc -A -o json | jq -r '
  .items[] | select(.spec.type == "LoadBalancer" or .spec.type == "NodePort"
    or ((.spec.externalIPs // []) | length > 0))
  | [.metadata.namespace,.metadata.name,.spec.type] | @tsv'
```

Inventaris terakhir tidak seharusnya menampilkan Service publik milik RabbitLab dalam profil privat. Jika ada, cek chart dan pemiliknya terlebih dahulu. Cek juga NodeBalancers di Cloud Manager. Uji route dan sertifikat setelah konfirmasi Service memiliki port TLS 443. Terminal pertama menjalankan tunnel.

```zsh
read -r 'NGF_NS?Namespace data plane NGF: '
read -r 'NGF_SVC?Nama Service data plane NGF: '
rabbitlab_kubectl -n "$NGF_NS" get service "$NGF_SVC" -o json |
  jq -e '.spec.type == "ClusterIP" and any(.spec.ports[]; .port == 443)' &&
rabbitlab_kubectl -n "$NGF_NS" port-forward --address 127.0.0.1 "service/$NGF_SVC" 18443:443
```

Di terminal kedua (zsh), edge memakai sertifikat Let's Encrypt production untuk hostname `lab.jai-dev.work` sehingga curl memakai trust sistem (tanpa `--cacert` CA lab). Contoh mengasumsikan alamat bind localhost. Nama harus cocok dengan listener dan SAN. Opsi `--resolve` menjaga hostname dan SNI tanpa mengedit hosts.

```zsh
read -r 'LAB_CA?Path file sertifikat CA publik lab: '
curl --noproxy lab.jai-dev.work --fail --show-error --silent \
  --resolve lab.jai-dev.work:18443:127.0.0.1 \
  -o /dev/null -w 'UI HTTP %{http_code}\n' https://lab.jai-dev.work:18443/
```

Untuk browser Windows, petakan `127.0.0.1 lab.jai-dev.work` di file hosts Windows bila perlu; tidak perlu trust CA lab untuk edge karena sertifikat Let's Encrypt sudah dipercaya sistem. Jika WSL berhasil tetapi Windows gagal, periksa forwarding localhost WSL, proxy dan resolusi hostname di Windows. Jangan membuka tunnel pada semua interface. Setelah demo hentikan tunnel dengan Ctrl+C, buang mapping yang baru ditambahkan dan hapus trust lab khusus uji.

Lulus bila UI terbuka, request API benar-benar terlihat di Kong, dan pesanan dapat ditelusuri hingga event dan query backend. Respons HTTP 200 untuk halaman React saja belum cukup.

## 7. Membuat ulang dengan Terraform

Gunakan [modul Terraform](infra/terraform/lke) dan [panduan Terraform](docs/runbooks/02-terraform.md). Instal Terraform sesuai versi yang dideklarasikan modul, lalu verifikasi dengan `terraform version`. Lihat [panduan instalasi resmi](https://developer.hashicorp.com/terraform/install). Jalur ini terpisah dari pembuatan lewat UI. Contoh mengasumsikan direktori `infra/terraform/lke` dan alamat resource `linode_lke_cluster.rabbitlab`. Sesuaikan dengan modul yang direview. Jika belum ada modul, jangan menjalankan perintah di folder Terraform lain.

1. Tentukan pemilik cluster. Bila cluster manual masih aktif dan hanya dipakai sehari, kelola dan tutup lewat Cloud Manager. Gunakan Terraform pada sesi baru setelah memastikan cluster lama dan resource turunannya sudah tidak ada. Untuk mengambil alih cluster lama, gunakan prosedur import di bawah.
2. Siapkan backend state terproteksi, enkripsi, kontrol akses dan locking yang sesuai. State dan file plan dapat memuat data sensitif termasuk kubeconfig. Jauhkan `*.tfstate*`, file plan, credential dan tfvars privat dari Git. Simpan lockfile provider yang telah ditinjau di Git.
3. Periksa contoh variabel dari repo. Isi region, label, minor versi, ID SKU yang cocok dengan layar, jumlah worker dan CIDR egress. Jangan menggunakan IP contoh sebagai satu-satunya entri ACL. Pastikan terraform tidak mengaktifkan add-on HA atau autoscaler tanpa disengaja.
4. Buat token berumur terbatas melalui pengaturan API akun. Beri scope minimum sesuai operasi modul. Baca token secara lokal dengan xtrace mati. Hapus dari environment segera setelah selesai. Contoh berikut dijalankan dari root repo yang benar menggunakan zsh.

```zsh
umask 077
set +x
export LAB_TF="$PWD/infra/terraform/lke"
export LAB_VAR_FILE="$HOME/.local/share/rabbitlab/lke.tfvars"
export LAB_HOME="$HOME/.local/share/rabbitlab"
install -d -m 700 "$LAB_HOME"
test -d "$LAB_TF" && terraform -chdir="$LAB_TF" fmt -check -recursive
terraform -chdir="$LAB_TF" init
terraform -chdir="$LAB_TF" validate
terraform -chdir="$LAB_TF" workspace show
read -r -s 'LINODE_TOKEN?Token API sementara untuk Terraform: '
printf '\n'
export LINODE_TOKEN
```

**Cabang adopsi saja.** Cocokkan pengaturan modul dengan objek nyata termasuk urutan node pool. Pastikan state yang dipilih belum mengelola cluster tersebut dan tidak ada state lain yang memilikinya. Cadangkan state secara aman sebelum import. Periksa [format import dari provider](https://registry.terraform.io/providers/linode/linode/latest/docs/resources/lke_cluster).

```zsh
read -r 'LAB_CLUSTER_ID?ID numerik cluster manual yang sudah diverifikasi: '
if [[ "$LAB_CLUSTER_ID" =~ ^[0-9]+$ ]]; then
  terraform -chdir="$LAB_TF" import -var-file="$LAB_VAR_FILE" linode_lke_cluster.rabbitlab "$LAB_CLUSTER_ID"
fi
```

**Untuk kedua jalur**, jalankan plan lalu review di terminal privat. Jangan bagikan output mentah.

```zsh
terraform -chdir="$LAB_TF" plan -var-file="$LAB_VAR_FILE" -out="$LAB_HOME/lke.tfplan" &&
terraform -chdir="$LAB_TF" show "$LAB_HOME/lke.tfplan"
```

Setelah import, targetnya tidak ada perubahan. Jika plan ingin membuat pool baru, mengganti cluster, menghapus resource atau mengaktifkan HA, hentikan proses. Perbaiki input dan periksa state kembali. Untuk cluster baru, pastikan plan hanya memuat identitas, resource dan biaya yang disetujui.

**Operasi berbayar.** Untuk pembuatan baru, setelah review, jalankan `terraform -chdir="$LAB_TF" apply "$LAB_HOME/lke.tfplan"` secara manual. Saved plan dapat diterapkan tanpa dialog konfirmasi berikutnya. Cek kembali Cloud Manager, ulangi bagian 4–5 dan jalankan `terraform -chdir="$LAB_TF" plan -var-file="$LAB_VAR_FILE"` untuk memastikan tidak ada selisih. Hapus akses sementara dengan `unset LINODE_TOKEN`, amankan plan dan cabut token yang sudah tidak diperlukan. Jangan menyalin kubeconfig dari Terraform ke log CI.

## 8. Diagnosis cepat

| Gejala | Periksa dahulu | Pemulihan dan bukti |
|---|---|---|
| API timeout dari WSL | Endpoint, DNS, VPN, proxy dan allowlist IP keluar | Perbarui ACL secara terbatas, tunggu propagasi, ulangi `rabbitlab_kubectl cluster-info`. |
| Unauthorized atau Forbidden | File lab, masa berlaku credential, identitas dan `auth can-i` | Download ulang kubeconfig khusus lab bila tidak berlaku. Perbaiki hak minimum bila akses ditolak. |
| Node Ready tetapi pod Pending | Event pod, taint, requests, anti-affinity dan PVC | Tindak penyebab yang dilaporkan scheduler. Periksa kembali distribusi dan kesehatan anggota. |
| PVC Pending | StorageClass, CSI, region, quota dan binding mode | Pada WaitForFirstConsumer, periksa pod pemakai. Untuk multi-attach, pastikan node lama melepas volume sebelum reattach. |
| Gateway belum terprogram | Kondisi GatewayClass, Gateway dan parent HTTPRoute | Periksa Accepted, Programmed dan ResolvedRefs pada resource yang relevan, listener, backend, TLS dan izin lintas namespace. |
| UI berhasil tetapi API 404 | Hostname, path, urutan match, konfigurasi prefix NGF serta Kong | Cocokkan request ID pada log kedua proxy dan service. Buktikan status dan tipe respons API. |
| API 502/503 | EndpointSlice, port upstream, readiness, TLS dan NetworkPolicy | Perbaiki jalur yang gagal. Jangan menonaktifkan seluruh kebijakan jaringan atau validasi TLS. |
| Kredit turun saat lab sudah ditutup | Waktu pencatatan, Volumes, NodeBalancers dan Linodes | Cocokkan inventaris ID dengan run, hapus hanya sisa lab yang dipastikan boleh dibuang. Periksa Billing kembali. |

## 9. Tutup lab tanpa meninggalkan resource yang tidak disengaja

**Keputusan data mendahului penghapusan.** Menghapus cluster bersifat permanen. Volume yang dipertahankan tetap dapat menimbulkan biaya. Menyalakan kembali cluster baru dengan label sama tidak memulihkan data lama.

1. Catat endpoint, ID cluster, UID `kube-system` dan UID namespace run. Cocokkan dengan catatan awal serta status GitOps. Hentikan generator beban, blokir checkout baru dan tunggu consumer menyelesaikan pesan yang diterima. Catat order nonterminal, ready/unacked, retry, DLQ dan outbox. Putuskan nasib transaksi yang tersisa.
2. Kumpulkan bukti uji dan backup yang dibutuhkan. Verifikasi restore data uji terisolasi. Ekspor definisi broker untuk topology, simpan backup PostgreSQL dan snapshot Vault beserta prosedur pemulihan kunci secara aman di luar cluster. Ekspor definitions tidak menyimpan isi message. Jangan menyimpan satu-satunya backup di PVC yang akan dihapus.
3. Ambil inventaris terakhir melalui CLI dan cocokkan dengan ID di Cloud Manager. Jangan gabungkan dua run di satu direktori.

```zsh
umask 077
install -d -m 700 "${LAB_HOME:?Ulangi bagian 4}/evidence"
RUN_DIR="$(mktemp -d "$LAB_HOME/evidence/closing.XXXXXXXX")"
test -d "${RUN_DIR:?Pembuatan folder inventaris gagal}"
printf 'Direktori inventaris %s\n' "$RUN_DIR"
rabbitlab_kubectl get namespace kube-system -o jsonpath='{.metadata.uid}{"\n"}'
rabbitlab_kubectl get nodes -o custom-columns='NAME:.metadata.name,ID:.spec.providerID' > "$RUN_DIR/nodes.txt"
rabbitlab_kubectl get pvc -A -o wide > "$RUN_DIR/claims.txt"
rabbitlab_kubectl get pv -o custom-columns='NAME:.metadata.name,NS:.spec.claimRef.namespace,CLAIM:.spec.claimRef.name,SC:.spec.storageClassName,RECLAIM:.spec.persistentVolumeReclaimPolicy,HANDLE:.spec.csi.volumeHandle' > "$RUN_DIR/volumes.txt"
rabbitlab_kubectl get svc -A -o wide > "$RUN_DIR/services.txt"
rabbitlab_kubectl get volumeattachment > "$RUN_DIR/attachments.txt"
wc -l "$RUN_DIR"/*.txt
```

4. Periksa keberhasilan setiap command dan baca berkas. File kosong akibat RBAC atau koneksi putus tidak membuktikan resource sudah hilang. Catat per volume nama pemilik, ID provider, keputusan simpan/hapus, bukti backup dan status biaya.
5. Cegah Argo CD memulihkan objek yang akan dihapus. Gunakan perubahan Git terkontrol atau hentikan rekonsiliasi pada Application dan parent yang tepat. Pahami efek cascade dan prune sebelum menghapus Application. Pertahankan operator, webhook, CSI, controller gateway dan akses Vault selama masih dibutuhkan.
6. Hapus akses publik opsional melalui pemilik Gateway/Service, kemudian tunggu NodeBalancer terkait hilang di cloud. Hentikan worker dan aplikasi melalui pemiliknya. Hapus resource kustom yang diputuskan boleh dibuang sesuai prosedur operator. Tunggu finalizer dan konfirmasi volume sudah lepas. Jangan menghapus CRD atau namespace secara paksa.
7. Untuk PV Delete, verifikasi penghapusan PVC benar-benar menghapus volume provider. Untuk PV Retain, catat volume yang sengaja dipertahankan dan biayanya. Bila volume tidak lagi diperlukan, cocokkan ID serta bukti backup sebelum menghapusnya melalui **Volumes**.
8. Bila pembuatan dilakukan manual dan belum diadopsi Terraform, buka **Kubernetes → rabbitmq-lab → Delete Cluster**. Cocokkan ID dan baca dialog sebelum mengonfirmasi. Bila Terraform pemiliknya, periksa ulang direktori, akses token sementara dan workspace sesuai bagian 7. Kemudian gunakan `terraform -chdir="$LAB_TF" plan -destroy -var-file="$LAB_VAR_FILE" -out="$LAB_HOME/destroy.tfplan"` dari state khusus lab. Periksa seluruh objek menggunakan `terraform -chdir="$LAB_TF" show "$LAB_HOME/destroy.tfplan"`. Setelah persetujuan, jalankan `terraform -chdir="$LAB_TF" apply "$LAB_HOME/destroy.tfplan"`. Gunakan hanya satu jalur penghapusan.
9. Periksa kembali **Kubernetes**, **Linodes**, **Volumes**, **NodeBalancers**, backup, IP tambahan dan layanan yang dibuat selama run. Bandingkan dengan baseline. Menghapus cluster belum menjamin semua layanan turunan hilang. [Dokumentasi penghapusan LKE](https://techdocs.akamai.com/cloud-computing/docs/manage-kubernetes-clusters-on-lke) menjelaskan resource yang dapat tertinggal.
10. Cabut credential sementara, hentikan port-forward, bersihkan entri hosts dan trust khusus lab. Periksa Billing ketika pemakaian terbaru sudah tercatat. Simpan waktu selesai, biaya aktual, kredit tersisa, ID resource yang sengaja dipertahankan dan waktu pemeriksaan ulang. Jika ada data yang belum muncul, tulis “menunggu pembaruan billing”.

**Kriteria penutupan** mencakup semua ID yang tercatat sudah terhapus atau disetujui untuk disimpan beserta biayanya, akses sementara dicabut, dan hasil uji tersimpan di luar cluster.

## Referensi tambahan

- [Mengelola LKE melalui kubectl](https://techdocs.akamai.com/cloud-computing/docs/manage-a-cluster-with-kubectl)
- [Versi Kubernetes LKE standar](https://techdocs.akamai.com/linode-api/reference/get-lke-versions)
- [Penyimpanan saat node pool di-drain](https://techdocs.akamai.com/cloud-computing/docs/drain-a-node-pool-on-lke-cluster)
- [Provider Terraform Linode](https://registry.terraform.io/providers/linode/linode/latest/docs)
- [Konfigurasi data plane NGF](https://docs.f5.com/nginx-gateway-fabric/2/how-to/data-plane-configuration/)
- [Kubernetes Pod Disruption Budget](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/)
- [RabbitMQ quorum queues](https://www.rabbitmq.com/docs/quorum-queues)
- [RabbitMQ Cluster Operator](https://www.rabbitmq.com/kubernetes/operator/using-operator)
- [RabbitMQ Messaging Topology Operator](https://www.rabbitmq.com/kubernetes/operator/using-topology-operator)
- [Vault Kubernetes auth](https://developer.hashicorp.com/vault/docs/auth/kubernetes) dan [Vault Secrets Operator](https://developer.hashicorp.com/vault/docs/deploy/kubernetes/vso)
