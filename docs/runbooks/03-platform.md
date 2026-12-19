# 03 · Bootstrap platform

Mulai dengan kubeconfig lab, tiga node Ready, CSI sehat, dan hasil render lengkap. Fase ini membuat workload dan PVC bila dijalankan sesudah persetujuan. Semua perintah di Bash dari root repo.

~~~mermaid
flowchart LR
 A[Preflight] --> B[Argo dan cert-manager]
 B --> C[CA dan sertifikat]
 C --> D[Vault 3 anggota Raft]
 D --> E[Unseal dan Kubernetes Auth]
 E --> F[VSO dan controller]
 F --> G[Telemetry]
 F --> H[Secret aplikasi]
 H --> J[CNPG dan RabbitMQ]
 J --> L[Topologi dan migrasi]
 L --> M[Worker dan Gateway]
~~~

1. Paket upstream dimiliki oleh server-side apply rabbitlab-platform. Argo mengelola AppProject dan fase aplikasi dari Git. Render memakai [pin chart](../../platform/packages.json) dan [lock](../../platform/upstream.lock.json).

   ~~~bash
   task render-platform
   source scripts/lab-context.sh
   lab_identify
   export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
   task bootstrap -- base
   export LAB_NAMESPACE_UID=$(lab_kubectl get namespace rabbitlab -o jsonpath='{.metadata.uid}')
   ~~~

2. Siapkan CA sekali. Pada resume gunakan file yang sama dan bandingkan fingerprint. Kunci di luar checkout.

   ~~~bash
   umask 077
   export LAB_HOME="$HOME/.local/share/rabbitlab"
   install -d -m 700 "$LAB_HOME"
   export LAB_CA_CERT="$LAB_HOME/ca.crt" LAB_CA_KEY="$LAB_HOME/ca.key"
   if [[ ! -e "$LAB_CA_CERT" && ! -e "$LAB_CA_KEY" ]]; then
     openssl req -x509 -newkey rsa:3072 -nodes -days 365 -keyout "$LAB_CA_KEY" \
       -out "$LAB_CA_CERT" -subj '/CN=RabbitLab CA' \
       -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign'
   fi
   openssl x509 -in "$LAB_CA_CERT" -noout -fingerprint -sha256
   bash scripts/bootstrap-ca.sh
   task bootstrap -- vault
   ~~~

3. Inisialisasi hanya vault-0 jika status initialized=false. Terminal A.

   ~~~bash
   kubectl --kubeconfig="$LAB_CONFIG" -n rabbitlab-vault port-forward --address 127.0.0.1 pod/vault-0 18200:8200
   ~~~

   Terminal B. Simpan output init terenkripsi dan distribusikan share di luar cluster. Gunakan pembungkus PGP sesuai kebijakan tim. Jalankan tiga kali unseal dengan share berbeda untuk setiap pod. Ulangi tunnel dan SNI dengan nama vault-1 dan vault-2 untuk follower. Jangan init ulang follower.

   ~~~bash
   export VAULT_ADDR=https://127.0.0.1:18200 VAULT_CACERT="$LAB_CA_CERT"
   export VAULT_TLS_SERVER_NAME=vault-0.vault-internal.rabbitlab-vault.svc
   vault status
   umask 077
   set -o noclobber
   vault operator init -key-shares=5 -key-threshold=3 -format=json > "$LAB_HOME/vault-init.json"
   set +o noclobber
   for share in 1 2 3; do vault operator unseal; done
   ~~~

4. Buka tunnel ke leader. Muat token bootstrap dengan xtrace mati dan konfigurasi GHCR read-only dari file JSON privat. Skrip memakai CAS untuk Secret baru, sehingga resume tidak merotasi password secara tidak sengaja. **Output ilustrasi** satu leader, dua follower, dan baris Configured untuk setiap path.

   ~~~bash
   set +x
   read -r -s -p 'Vault bootstrap token: ' VAULT_TOKEN
   printf '\n'
   export VAULT_TOKEN
   vault operator raft list-peers
   read -r -p 'Path Docker JSON GHCR read-only: ' LAB_GHCR_CONFIG
   python3 scripts/vault-configure.py --docker-config "$LAB_GHCR_CONFIG"
   unset VAULT_TOKEN
   task bootstrap -- controllers
   ~~~

   ServiceAccount Vault memanggil TokenReview lewat authDelegator. VSO meminta token pendek dengan audience vault untuk vault-sync. Role Vault membatasi satu KV path per policy. Runtime tidak melakukan automount. Hak membaca Secret Kubernetes setara dengan membaca credential backend. Rujuk [Kubernetes auth Vault](https://developer.hashicorp.com/vault/docs/auth/kubernetes) dan [pemetaan VSO](https://developer.hashicorp.com/vault/docs/deploy/kubernetes/vso/sources/vault).

5. Siapkan akun admin Grafana dari file Secret privat yang memiliki username dan password, namespace observability, nama grafana-admin. Siapkan Secret repo Argo read-only dengan label argocd.argoproj.io/secret-type=repository, namespace argocd, field type, url, username dan password. Terapkan file tanpa mencetak isinya.

   ~~~bash
   read -r -p 'Path Secret Grafana privat: ' LAB_GRAFANA_SECRET
   read -r -p 'Path Secret repo Argo privat: ' LAB_ARGO_REPO_SECRET
   lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f "$LAB_GRAFANA_SECRET"
   lab_kubectl apply --server-side --field-manager=rabbitlab-platform -f "$LAB_ARGO_REPO_SECRET"
   task bootstrap -- telemetry
   ~~~

6. Periksa EndpointSlice dan admission sebelum CR fase berikutnya. Jika penandatanganan webhook belum siap, cek Certificate, cert-manager cainjector dan log controller. Ulangi hanya fase yang tersendat.

   ~~~bash
   lab_kubectl -n cnpg-system get endpointslice
   lab_kubectl -n keda get endpointslice
   lab_kubectl -n rabbitmq-system get endpointslice,certificate
   lab_kubectl -n rabbitlab apply --dry-run=server -k platform/lke/state
   lab_kubectl -n rabbitlab apply --dry-run=server -k platform/lke/access
   ~~~

Vault 503 sealed membutuhkan unseal. Vault 403 membutuhkan perbaikan role, token atau audience. Rollback paket harus mempertimbangkan skema CRD dan format data upstream. Lanjut ke [data](04-data.md) setelah readiness.
