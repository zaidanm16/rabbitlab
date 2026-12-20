# 03 · Bootstrap platform

Mulai dengan kubeconfig lab, tiga node Ready, CSI sehat, dan hasil render lengkap. Simpan `LAB_ENDPOINT`, `LAB_CLUSTER_ID`, `LAB_SYSTEM_UID`, dan `LAB_NAMESPACE_UID` di `$LAB_HOME/cluster.env`; `source scripts/lab-env.sh` memuat nilai itu beserta kubeconfig, fungsi `lab_*`, `rabbitlab_kubectl`, dan alias `rk`. Fase ini membuat workload dan PVC bila dijalankan sesudah persetujuan. Semua perintah di zsh dari root repo.

![Bootstrap LKE dari preflight, base, dan Vault hingga controller. Telemetry bercabang dari controller. Secret aplikasi dan state mendahului topologi, migrasi, worker, dan Gateway.](../diagrams/bootstrap-platform.svg)

Garis putus-putus menunjukkan cabang telemetry. Ikuti gerbang readiness pada setiap fase sebelum menyinkronkan fase aplikasi berikutnya. Diagram per komponen dan nilai konfigurasinya ada di [platform pendukung](../platform.md).

1. Paket upstream dimiliki oleh server-side apply rabbitlab-platform. Argo mengelola AppProject dan fase aplikasi dari Git. Render memakai [pin chart](../../platform/packages.json) dan [lock](../../platform/upstream.lock.json).

   ~~~zsh
   source scripts/lab-env.sh
   task render-platform
   lab_identify
   export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
   task bootstrap -- base --dry-run
   task bootstrap -- base
   export LAB_NAMESPACE_UID=$(rk get namespace rabbitlab -o jsonpath='{.metadata.uid}')
   grep -q '^export LAB_NAMESPACE_UID=' "$LAB_HOME/cluster.env" ||
     printf 'export LAB_NAMESPACE_UID="%s"\n' "$LAB_NAMESPACE_UID" >> "$LAB_HOME/cluster.env"
   ~~~

   Semua fase `task bootstrap -- <fase> --dry-run` menampilkan namespace dan objek yang akan di-apply tanpa mengubah cluster dan tanpa syarat `RABBITLAB_APPLY`. Fase `base` membuat namespace, Argo CD, dan cert-manager. Manifest GitOps root diterapkan sekali di langkah 6 setelah seluruh fase platform siap; root Application `rabbitlab-root` lalu mengelola AppProject `rabbitlab` dan Application fase dari `gitops/argocd/`.

2. Siapkan CA sekali. Pada resume gunakan file yang sama dan bandingkan fingerprint. Simpan kunci di luar checkout.

   ![Peta TLS RabbitLab, dari bootstrap CA untuk RabbitMQ dan API Vault hingga trust terpisah untuk edge, CNPG, dan komponen internal.](../diagrams/platform-tls.svg)

   `bootstrap-ca.sh` menyiapkan Secret penandatangan di namespace `cert-manager` dan mendistribusikan `ca.crt` lewat `rabbitlab-trust` dan `vault-ca`. Fase `vault` menerapkan manifest issuer dan sertifikat, lalu menunggu `Certificate/vault` berstatus `Ready` sebelum memasang Vault. Broker akan memakai `broker-tls` saat fase data. Lihat [peta pemakaian CA](../platform.md#ca-internal-rabbitlab) untuk trust per klien dan [batas TLS lainnya](../platform.md#batas-tls-lainnya) untuk edge, CNPG, dan jalur HTTP.

   Sebelum `task bootstrap -- vault`, buat Secret `cert-manager/porkbun-api-credentials` dari file privat `$LAB_HOME/porkbun-api-key` dan `$LAB_HOME/porkbun-secret-key` (lihat [bab 11](11-tls-dns01.md)). Fase `vault` juga menerapkan `Certificate/rabbitlab-edge` dan `Certificate/rabbitlab-broker`; tanpa Secret ini challenge DNS-01 tertahan di `reading secret cert-manager/porkbun-api-credentials: not found`.

   ~~~zsh
   source scripts/lab-env.sh
   export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
   umask 077
   export LAB_CA_CERT="$LAB_HOME/ca.crt" LAB_CA_KEY="$LAB_HOME/ca.key"
   if [[ ! -e "$LAB_CA_CERT" && ! -e "$LAB_CA_KEY" ]]; then
     openssl req -x509 -newkey rsa:3072 -nodes -days 365 -keyout "$LAB_CA_KEY" \
       -out "$LAB_CA_CERT" -subj '/CN=RabbitLab CA' \
       -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign'
   fi
   chmod 600 "$LAB_CA_KEY" "$LAB_CA_CERT"
   openssl x509 -in "$LAB_CA_CERT" -noout -fingerprint -sha256
   bash scripts/bootstrap-ca.sh
   rk -n cert-manager create secret generic porkbun-api-credentials --dry-run=client -o yaml \
     --from-file=api-key=<(tr -d '\n' < "$LAB_HOME/porkbun-api-key") \
     --from-file=secret-key=<(tr -d '\n' < "$LAB_HOME/porkbun-secret-key") |
     rk apply --server-side --field-manager=rabbitlab-platform -f -
   task bootstrap -- vault
   ~~~

3. Inisialisasi hanya vault-0 jika status initialized=false. Tunggu pod Vault Running. Terminal A membuka tunnel ke vault-0.

   ~~~zsh
   source scripts/lab-env.sh
   rk -n rabbitlab-vault wait --for=jsonpath='{.status.phase}'=Running pod/vault-0 pod/vault-1 pod/vault-2 --timeout=300s
   rk -n rabbitlab-vault port-forward --address 127.0.0.1 pod/vault-0 18200:8200
   ~~~

   Terminal B. Simpan output init terenkripsi dan distribusikan share di luar cluster. Vault 2.2.x menulis share ke `unseal_keys_b64`; jangan init ulang follower. Unseal vault-0 memakai tiga share pertama.

   ~~~zsh
   source scripts/lab-env.sh
   umask 077
   export VAULT_ADDR=https://127.0.0.1:18200 VAULT_CACERT="$LAB_CA_CERT"
   export VAULT_TLS_SERVER_NAME=vault-0.vault-internal.rabbitlab-vault.svc
   vault status
   set -o noclobber
   vault operator init -key-shares=5 -key-threshold=3 -format=json > "$LAB_HOME/vault-init.json"
   set +o noclobber
   chmod 600 "$LAB_HOME/vault-init.json"
   for k in 0 1 2; do
     vault operator unseal "$(jq -r ".unseal_keys_b64[$k]" "$LAB_HOME/vault-init.json")" >/dev/null
   done
   vault status | grep -E 'Initialized|Sealed|HA Mode'
   ~~~

   Unseal follower vault-1 dan vault-2 memakai share yang sama. Gunakan port lokal berbeda agar tidak bentrok dengan tunnel vault-0. Probe `curl -k` di loop hanya mengecek apakah tunnel sudah merespons. Perintah Vault memakai `VAULT_CACERT` dan `VAULT_TLS_SERVER_NAME` untuk memverifikasi CA dan nama pod.

   ~~~zsh
   source scripts/lab-env.sh
   for idx in 1 2; do
     port=$((18200+idx))
     rk -n rabbitlab-vault port-forward --address 127.0.0.1 "pod/vault-$idx" "$port:8200" >"/tmp/opencode/pf-vault-$idx.log" 2>&1 &
     pf_pid=$!
     for i in {1..40}; do
       curl -sk --max-time 1 "https://127.0.0.1:$port/v1/sys/health" >/dev/null 2>&1 && break
       sleep 0.5
     done
     export VAULT_ADDR="https://127.0.0.1:$port" VAULT_CACERT="$LAB_CA_CERT"
     export VAULT_TLS_SERVER_NAME="vault-$idx.vault-internal.rabbitlab-vault.svc"
     for k in 0 1 2; do
       vault operator unseal "$(jq -r ".unseal_keys_b64[$k]" "$LAB_HOME/vault-init.json")" >/dev/null
     done
     vault status | grep -E 'Initialized|Sealed|HA Mode'
     kill "$pf_pid"
     wait "$pf_pid" 2>/dev/null || true
   done
   ~~~

   Ketiga pod Vault harus 1/1 Ready. Cek peer Raft sebelum lanjut; targetnya vault-0 leader dan vault-1/vault-2 follower.

   ~~~zsh
   rk -n rabbitlab-vault get pod -o wide
   ~~~

   UI Vault aktif di path `/ui/`; setelah unseal, buka lewat tunnel Service `vault-active` port 8200 (lihat [bab 15](15-port-forward.md) port `28608`). StatefulSet Vault memakai strategi `OnDelete`: setelah mengubah `platform/values/vault.yaml` dan `task render-platform`, terapkan fase `vault` lalu hapus/recreate pod satu per satu dan unseal ulang memakai share di `$LAB_HOME/vault-init.json`.

4. Buka tunnel ke leader (vault-0). Muat root token dari file init dengan xtrace mati. Package GHCR bersifat public sehingga tidak perlu pull secret. Skrip memakai CAS untuk Secret baru, sehingga resume tidak merotasi password secara tidak sengaja. **Output ilustrasi** satu leader, dua follower, dan baris Configured untuk setiap path.

   ~~~zsh
   source scripts/lab-env.sh
   export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
   rk -n rabbitlab-vault port-forward --address 127.0.0.1 pod/vault-0 18200:8200 >/tmp/opencode/pf-vault-configure.log 2>&1 &
   pf_pid=$!
   for i in {1..40}; do
     curl -sk --max-time 1 https://127.0.0.1:18200/v1/sys/health >/dev/null 2>&1 && break
     sleep 0.5
   done
   export VAULT_ADDR=https://127.0.0.1:18200 VAULT_CACERT="$LAB_CA_CERT"
   export VAULT_TLS_SERVER_NAME=vault-0.vault-internal.rabbitlab-vault.svc
   export VAULT_TOKEN=$(jq -r .root_token "$LAB_HOME/vault-init.json")
   set +x
   vault operator raft list-peers
   python3 scripts/vault-configure.py
   unset VAULT_TOKEN
   kill "$pf_pid"
   wait "$pf_pid" 2>/dev/null || true
   task bootstrap -- controllers
   ~~~

   Fase `controllers` memasang CRD Gateway API lalu CRD NGF sebelum CR `NginxGateway`/`NginxProxy`, dilanjutkan operator RabbitMQ, CNPG, KEDA, dan VSO.

   ServiceAccount Vault memanggil TokenReview lewat authDelegator. VSO meminta token pendek dengan audience vault untuk vault-sync. Role Vault membatasi satu KV path per policy. Runtime tidak melakukan automount. Hak membaca Secret Kubernetes setara dengan membaca credential backend. Rujuk [Kubernetes auth Vault](https://developer.hashicorp.com/vault/docs/auth/kubernetes) dan [pemetaan VSO](https://developer.hashicorp.com/vault/docs/deploy/kubernetes/vso/sources/vault).

5. Siapkan Secret admin Grafana dan Secret repo Argo CD (repo public, tanpa kredensial) di `$LAB_HOME`, lalu apply dan jalankan telemetry.

   ~~~zsh
   source scripts/lab-env.sh
   export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
   umask 077
   python3 - <<'PY'
   import os, secrets
   home = os.path.expanduser("~/.local/share/rabbitlab")
   pw = secrets.token_urlsafe(24)
   path = os.path.join(home, "grafana-admin.yaml")
   with open(path, "w") as f:
       f.write("apiVersion: v1\nkind: Secret\nmetadata:\n  name: grafana-admin\n  namespace: observability\nstringData:\n  username: admin\n  password: %s\n" % pw)
   os.chmod(path, 0o600)
   PY
   cat > "$LAB_HOME/argo-repo.yaml" <<'EOF'
   apiVersion: v1
   kind: Secret
   metadata:
     name: rabbitlab-repo
     namespace: argocd
     labels:
       argocd.argoproj.io/secret-type: repository
   stringData:
     type: git
     url: https://github.com/zaidanm16/rabbitlab.git
   EOF
   chmod 600 "$LAB_HOME/argo-repo.yaml"
   rk apply --server-side --field-manager=rabbitlab-platform \
     -f "$LAB_HOME/grafana-admin.yaml" -f "$LAB_HOME/argo-repo.yaml"
   task bootstrap -- telemetry
   rk -n observability rollout restart deployment/alloy deployment/alerts-victoria-metrics-alert-server
   ~~~

   Plugin Grafana `victoriametrics-logs-datasource` di `platform/values/grafana.yaml` memakai format `id@versi` (`victoriametrics-logs-datasource@0.36.1`) untuk Grafana 13. Jika Grafana CrashLoop dengan pesan `failed to install plugin ... 404`, periksa format tersebut.

6. Terapkan manifest GitOps root sekali. Pastikan commit yang ditinjau sudah di-push ke `main` karena Argo CD menarik definisi dari GitHub. Langkah ini membuat `AppProject/rabbitlab` dan Application fase (`rabbitlab-access`, `rabbitlab-state`, `rabbitlab-topology`, `rabbitlab-migrations`, `rabbitlab-apps`, `rabbitlab-edge`, `rabbitlab-backup`). Tanpa langkah ini, `task deploy -- project`/`access`/`state` di bab 04 akan gagal dengan pesan `Application ... belum ada`.

   ~~~zsh
   source scripts/lab-env.sh
   export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
   rk apply -f gitops/bootstrap.yaml
   rk -n argocd get application rabbitlab-root -o jsonpath='{.status.sync.status} {.status.health.status}{"\n"}'
   rk -n argocd get applications
   ~~~

   Tunggu `rabbitlab-root` berstatus `Synced Healthy` dan Application fase muncul sebelum menjalankan `task deploy -- <fase>` di bab 04.

7. Periksa EndpointSlice dan admission sebelum CR fase berikutnya. Jika penandatanganan webhook belum siap, cek Certificate, cert-manager cainjector dan log controller. Ulangi hanya fase yang tersendat. Jika `kube-state-metrics` gagal menghubungi apiserver (timeout ke `10.128.0.1:443`), pastikan NetworkPolicy `kube-state-metrics` di `platform/policies/runtime.yaml` sudah ter-apply.

   ~~~zsh
   source scripts/lab-env.sh
   rk -n cnpg-system get endpointslice
   rk -n keda get endpointslice
   rk -n rabbitmq-system get endpointslice,certificate
   rk -n rabbitlab apply --dry-run=server -k platform/lke/state
   rk -n rabbitlab apply --dry-run=server -k platform/lke/access
   rk -n observability get deploy,pod -o wide
   ~~~

   Test hook Helm (`vso-vault-secrets-operator-test`, `grafana-test`, `vault-server-test`, dll.) tidak lagi dirender karena `scripts/resolve-platform.py` memakai `helm template --skip-tests`. Jika pod `*-test` lama masih ada, hapus; itu sisa render sebelumnya, bukan workload. Lihat [bab 10](10-hardening.md) untuk hardening, backup, dan batasannya. Jika `argo-argocd-repo-server` atau `grafana` sering `Evicted` dengan pesan ephemeral local storage melebihi limit, naikkan default `ephemeral-storage` limit di `scripts/resolve-platform.py` (saat ini 1Gi) lalu `task render-platform` dan ulangi fase terkait. Jika re-apply `base` gagal pada Job `cert-manager-startupapicheck` yang immutable setelah perubahan resource, hapus Job itu lalu ulangi `task bootstrap -- base`.

   Vault 503 sealed membutuhkan unseal. Vault 403 membutuhkan perbaikan role, token atau audience. Rollback paket harus mempertimbangkan skema CRD dan format data upstream. Lanjut ke [data](04-data.md) setelah readiness.
