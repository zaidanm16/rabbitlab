# 11 · TLS edge dengan Let's Encrypt DNS-01 (Porkbun)

Domain edge: `lab.jai-dev.work` (NS `jai-dev.work` di Porkbun). Sertifikat internal Vault, broker RabbitMQ, dan CA lab tetap memakai `ClusterIssuer rabbitlab-ca` (self-signed internal) dan tidak diubah.

## Komponen

- Chart `cert-manager-webhook-porkbun` `2.0.12` (pin di `platform/packages.json` + `platform/upstream.lock.json`), namespace `cert-manager`.
- Values `platform/values/porkbun-webhook.yaml`: `groupName: acme.jai-dev.work`, 2 replika, PDB `minAvailable: 1`, RBAC hanya membaca Secret `porkbun-api-credentials` di namespace `cert-manager`.
- Secret `porkbun-api-credentials` (di luar Git) di namespace `cert-manager` berisi `api-key` dan `secret-key`; dibuat dari file privat `~/.local/share/rabbitlab/porkbun-api-key` dan `porkbun-secret-key`.
- `platform/lke/certificates/issuers.yaml`: `ClusterIssuer` ACME `letsencrypt-staging` dan `letsencrypt-production` dengan solver webhook Porkbun (`groupName: acme.jai-dev.work`, `solverName: porkbun`).
- `Certificate rabbitlab-edge` di `platform/lke/certificates/certificates.yaml`: `secretName: rabbitlab-edge-tls`, `dnsNames: [lab.jai-dev.work]`, `issuerRef: letsencrypt-production`, `duration: 720h`, `renewBefore: 168h`.
- `Certificate rabbitlab-broker`: `secretName: rabbitlab-broker-tls`, `dnsNames: [broker.jai-dev.work]`, issuer production yang sama. Gateway listener `https-broker` + HTTPRoute `rabbitlab-broker` + `BackendTLSPolicy` di `platform/lke/edge/gateway.yaml` melayani RabbitMQ Management; akses lewat tunnel NGF privat 18443 dengan hosts/resolve `broker.jai-dev.work` (tidak perlu A record publik, hanya TXT DNS-01 sementara).
- Gateway/HTTPRoute di `platform/lke/edge/gateway.yaml` memakai hostname `lab.jai-dev.work`; Order API `PUBLIC_ORIGIN=https://lab.jai-dev.work:18443`.
- Chart webhook dipasang oleh `scripts/bootstrap.sh` fase `base` setelah cert-manager siap.

## Prasyarat Porkbun

- API key/secret valid dan **API Access diaktifkan untuk domain `jai-dev.work`** (Domain Management → Details → API Access). Tanpa itu API mengembalikan error "Domain is not opted in to API access".
- Egress NetworkPolicy `platform-egress` untuk `cert-manager` harus mengizinkan DNS ke nameserver eksternal (UDP/TCP 53 ke `0.0.0.0/0`) selain kube-dns, karena cert-manager melakukan self-check propagasi TXT langsung ke nameserver authoritative. Tanpa aturan ini challenge tertahan di `dial tcp ...:53: i/o timeout`.
- Email ACME pada ClusterIssuer saat ini memakai email di git config operator (`zaidanmuhammad169@gmail.com`); ganti di `issuers.yaml` bila perlu.

## Menerbitkan dan verifikasi

1. Pastikan Secret Porkbun ada di namespace `cert-manager`, lalu terapkan manifest:
   ```zsh
   source scripts/lab-env.sh
   rk -n cert-manager create secret generic porkbun-api-credentials --dry-run=client -o yaml \
     --from-file=api-key=<(tr -d '\n' < "$LAB_HOME/porkbun-api-key") \
     --from-file=secret-key=<(tr -d '\n' < "$LAB_HOME/porkbun-secret-key") |
     rk apply --server-side --field-manager=rabbitlab-platform -f -
   rk apply --server-side --field-manager=rabbitlab-platform -k platform/lke/certificates
   rk -n rabbitlab get certificate,challenge,order
   ```
2. Uji staging lebih dulu bila mengubah domain/solver: ubah sementara `issuerRef` ke `letsencrypt-staging`, tunggu `Certificate Ready=True`, cek `openssl s_client`, lalu kembalikan ke `letsencrypt-production` dan apply ulang. Produksi pernah terbit hingga status `Ready=True` dengan issuer `Let's Encrypt`.
3. Verifikasi melalui tunnel:
   ```zsh
   rk -n rabbitlab port-forward --address 127.0.0.1 svc/rabbitlab-nginx 18443:443
   curl --noproxy lab.jai-dev.work --resolve lab.jai-dev.work:18443:127.0.0.1 \
     -sS -o /dev/null -w 'HTTP %{http_code}\n' https://lab.jai-dev.work:18443/
   echo | openssl s_client -connect 127.0.0.1:18443 -servername lab.jai-dev.work 2>/dev/null |
     openssl x509 -noout -issuer -dates -ext subjectAltName
   ```
4. Untuk browser Windows: hosts `127.0.0.1 lab.jai-dev.work`; tidak perlu impor CA lab untuk edge. DNS A record publik tidak diperlukan karena akses tetap tunnel privat; hanya TXT `_acme-challenge.lab.jai-dev.work` yang dibuat sementara oleh webhook.

## Troubleshooting

- Jika `Certificate/rabbitlab-edge` gagal dengan `Failed to finalize Order: 404 urn:ietf:params:acme:error:malformed: Certificate not found` setelah challenge DNS-01 `valid`, cert-manager menjadwalkan retry dengan backoff (sekitar 1 jam) dan Gateway tetap memakai listener HTTPS invalid sampai Secret `rabbitlab-edge-tls` ada. `Certificate/rabbitlab-edge` berasal dari manifest `platform/lke/certificates` (diterapkan saat `task bootstrap -- vault`), bukan dari Application Argo `rabbitlab-edge`. Pastikan Secret `cert-manager/porkbun-api-credentials` benar, lalu hapus CertificateRequest gagal agar cert-manager membuat order baru; jika backoff masih menahan, hapus Order gagal dan Certificate lalu terapkan ulang manifest sertifikat:
  ```zsh
  source scripts/lab-env.sh
  rk -n rabbitlab get certificate,order,challenge,certificaterequest
  rk -n rabbitlab delete certificaterequest rabbitlab-edge-1
  # bila Certificate masih backoff/order lama menahan:
  rk -n rabbitlab delete order rabbitlab-edge-1-2663460631
  rk -n rabbitlab delete certificate rabbitlab-edge
  rk apply --server-side --field-manager=rabbitlab-platform -k platform/lke/certificates
  # pantau sampai Certificate Ready=True dan Secret rabbitlab-edge-tls ada
  rk -n rabbitlab get certificate rabbitlab-edge -w
  ```
  Jangan mengulang hapus/terbit berulang karena dapat memicu rate limit Let's Encrypt; uji staging lebih dulu bila mengubah domain/solver dengan `letsencrypt-staging`.
- Jika `task deploy -- edge` atau `task verify-lke` gagal karena HTTPRoute `Accepted=False` padahal Gateway `Programmed`, periksa listener HTTPS Gateway (`rk -n rabbitlab describe gateway rabbitlab`) dan status Certificate di atas; setelah `rabbitlab-edge-tls` ada dan listener valid, ulangi `task deploy -- edge`.

## Rotasi kredensial

Jika API key Porkbun diganti, perbarui Secret `porkbun-api-credentials` di `cert-manager`, lalu biarkan cert-manager memperbarui sertifikat sebelum `renewBefore` (7 hari). Jangan menaruh key di Git.
