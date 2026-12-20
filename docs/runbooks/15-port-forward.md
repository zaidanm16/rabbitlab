# 15 · Akses platform lewat port-forward

Semua Service platform di LKE berjenis `ClusterIP`, jadi akses dari workstation memakai `kubectl port-forward` yang terikat hanya ke `127.0.0.1` lewat kubeconfig lab (`rk`). Jangan memakai port umum seperti `3000`, `8080`, `8200`, `8443`, `9090`, atau `15671` agar tidak bentrok dengan tool lain di workstation. Runbook ini memakai rentang **28601–28609**; hanya edge storefront/API yang tetap memakai konvensi lama **18443** (sudah dipakai di bab 05, 11, 12, dan 13).

## Prasyarat

```zsh
source scripts/lab-env.sh
lab_identify && echo identitas-ok
# pastikan belum ada yang mendengarkan di port yang dipakai
for p in 18443 28601 28602 28603 28604 28605 28606 28607 28608 28609; do
  ss -ltnH "sport = :$p" | grep -q . && echo "port $p terpakai"
done
```

Port-forward hanya butuh `lab_identify`, tidak butuh `RABBITLAB_APPLY` karena tidak mengubah cluster.

## Peta port

| Platform | Namespace | Service | Remote | Lokal | Akses |
| --- | --- | --- | ---: | ---: | --- |
| Storefront + API (NGF edge) | `rabbitlab` | `rabbitlab-nginx` | 443 | **18443** | `https://lab.jai-dev.work:18443` |
| RabbitMQ Management via edge | `rabbitlab` | `rabbitlab-nginx` | 443 | **18443** | `https://broker.jai-dev.work:18443` |
| Argo CD | `argocd` | `argo-argocd-server` | 443 | **28601** | `https://127.0.0.1:28601` |
| Grafana | `observability` | `grafana` | 80 | **28602** | `http://127.0.0.1:28602` |
| VictoriaMetrics | `observability` | `victoria-metrics-victoria-metrics-single-server` | 8428 | **28603** | `http://127.0.0.1:28603/vmui/` |
| VictoriaLogs | `observability` | `victoria-logs-victoria-logs-single-server` | 9428 | **28604** | `http://127.0.0.1:28604/select/vmui/` |
| Tempo | `observability` | `tempo` | 3200 | **28605** | `http://127.0.0.1:28605/ready` |
| Alloy | `observability` | `alloy` | 12345 | **28606** | `http://127.0.0.1:28606/` |
| vmalert | `observability` | `alerts-victoria-metrics-alert-server` | 8880 | **28607** | `http://127.0.0.1:28607/vmalert/` |
| Vault API | `rabbitlab-vault` | `vault-active` | 8200 | **28608** | `https://127.0.0.1:28608` |
| RabbitMQ Management | `rabbitlab` | `broker` | 15671 | **28609** | `https://broker.rabbitlab.svc:28609` |

Jalankan satu tunnel per terminal, contoh:

```zsh
rk -n argocd port-forward --address 127.0.0.1 svc/argo-argocd-server 28601:443
rk -n observability port-forward --address 127.0.0.1 svc/grafana 28602:80
rk -n observability port-forward --address 127.0.0.1 svc/victoria-metrics-victoria-metrics-single-server 28603:8428
rk -n observability port-forward --address 127.0.0.1 svc/victoria-logs-victoria-logs-single-server 28604:9428
rk -n observability port-forward --address 127.0.0.1 svc/tempo 28605:3200
rk -n observability port-forward --address 127.0.0.1 svc/alloy 28606:12345
rk -n observability port-forward --address 127.0.0.1 svc/alerts-victoria-metrics-alert-server 28607:8880
rk -n rabbitlab-vault port-forward --address 127.0.0.1 svc/vault-active 28608:8200
rk -n rabbitlab port-forward --address 127.0.0.1 svc/broker 28609:15671
```

Atau buka semua sekaligus di satu terminal:

```zsh
source scripts/lab-env.sh
lab_identify || exit 1
tunnels=(
  "argocd argo-argocd-server 28601 443"
  "observability grafana 28602 80"
  "observability victoria-metrics-victoria-metrics-single-server 28603 8428"
  "observability victoria-logs-victoria-logs-single-server 28604 9428"
  "observability tempo 28605 3200"
  "observability alloy 28606 12345"
  "observability alerts-victoria-metrics-alert-server 28607 8880"
  "rabbitlab-vault vault-active 28608 8200"
  "rabbitlab broker 28609 15671"
)
pids=()
for spec in "${tunnels[@]}"; do
  read -r ns svc local remote <<< "$spec"
  rk -n "$ns" port-forward --address 127.0.0.1 "svc/$svc" "$local:$remote" \
    >"/tmp/opencode/pf-$local.log" 2>&1 &
  pids+=(${!})
done
trap 'kill "${pids[@]}" 2>/dev/null' INT TERM EXIT
```

Tunnel berhenti saat terminal ditutup atau `Ctrl+C`; log tiap tunnel ada di `/tmp/opencode/pf-<port>.log`.

## Detail akses

### Storefront + API — 18443

```zsh
rk -n rabbitlab port-forward --address 127.0.0.1 svc/rabbitlab-nginx 18443:443
```

Buka `https://lab.jai-dev.work:18443` di browser dengan mapping hosts `127.0.0.1 lab.jai-dev.work`, atau uji dengan curl:

```zsh
curl --noproxy lab.jai-dev.work --resolve lab.jai-dev.work:18443:127.0.0.1 \
  --fail-with-body -sS -o /dev/null -w 'HTTP %{http_code}\n' \
  https://lab.jai-dev.work:18443/api/v1/catalog
```

Sertifikat edge diterbitkan Let's Encrypt; tidak perlu impor CA lab untuk jalur ini. Domain `broker.jai-dev.work` memakai tunnel NGF yang sama (lihat bagian RabbitMQ Management).

### Argo CD — 28601

- URL: `https://127.0.0.1:28601` (sertifikat internal Argo CD; terima peringatan di browser atau `--insecure` di CLI).
- Username: `admin`; password awal dari Secret `argocd/argocd-initial-admin-secret`:

```zsh
rk -n argocd get secret argocd-initial-admin-secret -o jsonpath='{.data.password}' | base64 -d; echo
```

Cek API:

```zsh
curl -sk https://127.0.0.1:28601/api/version
```

### Grafana — 28602

- URL: `http://127.0.0.1:28602`
- Username `admin`; password ada di Secret `observability/grafana-admin` key `password` atau file privat `$LAB_HOME/grafana-admin.yaml`. Jangan mencetak password ke log/bukti.

```zsh
curl -s http://127.0.0.1:28602/api/health
```

Datasource Grafana sudah diarahkan ke VictoriaMetrics (`:8428`), VictoriaLogs (`:9428`), dan Tempo (`:3200`) di dalam cluster, jadi dashboard/Explore tetap berjalan lewat tunnel Grafana saja.

### VictoriaMetrics — 28603

- UI: `http://127.0.0.1:28603/vmui/`
- Health: `http://127.0.0.1:28603/health`

```zsh
curl -s http://127.0.0.1:28603/health
curl -sG --data-urlencode 'query=up' http://127.0.0.1:28603/api/v1/query
```

### VictoriaLogs — 28604

- UI: `http://127.0.0.1:28604/select/vmui/`
- Health: `http://127.0.0.1:28604/health`

Contoh query LogsQL untuk log namespace aplikasi:

```zsh
curl -sG http://127.0.0.1:28604/select/logsql/query \
  --data-urlencode 'query={namespace="rabbitlab"}' --data-urlencode 'limit=20'
```

### Tempo — 28605

- Readiness: `http://127.0.0.1:28605/ready`
- Root `/` memang 404; gunakan Grafana Explore (datasource Tempo) atau HTTP API Tempo lewat porta ini.

```zsh
curl -s http://127.0.0.1:28605/ready
```

### Alloy — 28606

- UI: `http://127.0.0.1:28606/`
- Readiness: `http://127.0.0.1:28606/-/ready`

```zsh
curl -s http://127.0.0.1:28606/-/ready
```

### vmalert — 28607

- UI: `http://127.0.0.1:28607/vmalert/`
- Health: `http://127.0.0.1:28607/health`
- Rules API: `http://127.0.0.1:28607/vmalert/api/v1/rules`

```zsh
curl -s http://127.0.0.1:28607/health
curl -s http://127.0.0.1:28607/vmalert/api/v1/rules | jq '.data.groups[].name'
```

### Vault API — 28608

UI Vault aktif di path `/ui/` (port ini juga untuk API/CLI harian). Sertifikat Vault ditandatangani CA lab, jadi gunakan CA dan SNI `vault-active.rabbitlab-vault.svc`:

```zsh
curl --cacert "$LAB_CA_CERT" \
  --resolve vault-active.rabbitlab-vault.svc:28608:127.0.0.1 \
  -sS https://vault-active.rabbitlab-vault.svc:28608/v1/sys/health | jq '{initialized,sealed}'
curl --cacert "$LAB_CA_CERT" \
  --resolve vault-active.rabbitlab-vault.svc:28608:127.0.0.1 \
  -o /dev/null -w 'HTTP %{http_code}\n' \
  https://vault-active.rabbitlab-vault.svc:28608/ui/
```

Untuk browser, tambahkan `127.0.0.1 vault-active.rabbitlab-vault.svc` ke hosts lalu buka `https://vault-active.rabbitlab-vault.svc:28608/ui/` dan percayai CA lab atau terima peringatan sertifikat. Jika Vault di-restart, pod kembali sealed dan harus di-unseal memakai share di `$LAB_HOME/vault-init.json`.

Bab 03 memakai port `18200` untuk inisialisasi/unseal/konfigurasi; untuk akses harian gunakan `28608`. Jika ingin memakai Vault CLI:

```zsh
export VAULT_ADDR=https://127.0.0.1:28608
export VAULT_CACERT="$LAB_CA_CERT"
export VAULT_TLS_SERVER_NAME=vault-active.rabbitlab-vault.svc
vault status
```

### RabbitMQ Management — 28609

Management API/UI RabbitMQ memakai HTTPS (15671) dengan sertifikat CA lab dan nama `broker.rabbitlab.svc`:

```zsh
user=$(rk -n rabbitlab get secret broker-default-user -o jsonpath='{.data.username}' | base64 -d)
pass=$(rk -n rabbitlab get secret broker-default-user -o jsonpath='{.data.password}' | base64 -d)
curl --cacert "$LAB_CA_CERT" --resolve broker.rabbitlab.svc:28609:127.0.0.1 \
  -u "$user:$pass" -sS https://broker.rabbitlab.svc:28609/api/overview | jq '{rabbitmq_version, object_totals}'
unset user pass
```

Untuk browser, tambahkan `127.0.0.1 broker.rabbitlab.svc` ke hosts lalu buka `https://broker.rabbitlab.svc:28609/` dan percayai CA lab atau terima peringatan sertifikat. Jangan menyalin password Secret ke bukti.

Alternatif lewat edge privat NGF (tanpa CA lab, sertifikat Let's Encrypt untuk `broker.jai-dev.work`): buka tunnel `svc/rabbitlab-nginx 18443:443`, tambahkan `127.0.0.1 broker.jai-dev.work` ke hosts, lalu buka `https://broker.jai-dev.work:18443/`. Dengan curl:

```zsh
rk -n rabbitlab port-forward --address 127.0.0.1 svc/rabbitlab-nginx 18443:443
# terminal kedua:
curl --noproxy '*' --resolve broker.jai-dev.work:18443:127.0.0.1 \
  -u "$user:$pass" -sS https://broker.jai-dev.work:18443/api/overview | jq '{rabbitmq_version, object_totals}'
```

Route edge ini memakai `BackendTLSPolicy` ke Service `broker:15671` dengan CA internal; tidak ada NodeBalancer atau A record publik yang dibuat. Aksesnya setara storefront privat: lewat tunnel NGF yang sama. [Bab 11](11-tls-dns01.md) mencatat Certificate `rabbitlab-broker` (DNS-01 Porkbun) untuk hostname ini.

## Yang tidak perlu port-forward

- **PostgreSQL CNPG**: tidak punya UI; gunakan `rk -n rabbitlab exec` / psql seperti di [bab 04](04-data.md) atau lewat Service `postgres-rw` internal.
- **RabbitMQ AMQP 5671 dan metrics 15691**: dipakai aplikasi/Alloy di dalam cluster; untuk operasi gunakan `rk exec broker-server-0 -- rabbitmqctl ...` atau Management API di atas.
- **Kong Admin API**: sengaja dimatikan (`KONG_ADMIN_LISTEN=off`); akses API lewat edge NGF 18443.
- **cert-manager, KEDA, VSO, CNPG, NGF, kube-state-metrics**: tidak punya UI; periksa lewat `rk`/`kubectl`, log pod, atau metrics di VictoriaMetrics. Jika butuh metrics `/metrics` sementara, tambahkan tunnel baru dengan port lokal lain (mis. `28611`) dan Service yang sesuai.

## Troubleshooting

- **`bind: address already in use`**: cek `ss -ltnH "sport = :<port>"` lalu ganti port lokal, hindari port umum dan port yang sudah dipakai tunnel lain. Jangan menjalankan dua tunnel di port lokal yang sama.
- **Tunnel langsung berhenti**: lihat `/tmp/opencode/pf-<port>.log`; pastikan pod Service Running dan `lab_identify` lulus.
- **401/403 di API internal**: pastikan memakai CA/SNI yang benar (`--cacert "$LAB_CA_CERT" --resolve <nama-svc>:<port>:127.0.0.1`) dan token/password dari sumber privat.
- **Grafana/Argo meminta login ulang setelah rebuild**: Secret awal bisa berganti; ambil ulang dari cluster seperti perintah di atas.
- **Port-forward tidak boleh dibiarkan terbuka ke `0.0.0.0`**: selalu pakai `--address 127.0.0.1` dan tutup tunnel setelah selesai.
