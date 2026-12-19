# 13 · Tutorial rilis image dan promosi digest

Alur ini dipakai setelah ada perubahan kode aplikasi (mis. frontend `apps/store`) yang sudah di-commit dan di-push ke `main`. Perubahan kode saja tidak mengubah image di cluster: Argo CD men-deploy image dari **digest** yang tercatat di `gitops/images.json` → ditulis ke `platform/lke/apps/kustomization.yaml` dan `platform/lke/migrations/kustomization.yaml` oleh `scripts/render-lke.py`.

## Pemetaan image

| Image GHCR | Isi | Dipakai oleh |
|---|---|---|
| `rabbitlab-node` | Node.js | Order (`order-api`, `order-worker`, `order-relay`), Notification |
| `rabbitlab-go` | Go | Inventory, Audit |
| `rabbitlab-payment` | Rust | Payment, Provider |
| `rabbitlab-store` | React/Vite frontend | Store (UI) |
| `rabbitlab-migrations` | Script migrasi | Job `migrate-*` |

## 1. Pastikan commit sudah di `main`

```zsh
git status
git push origin main
export SHA=$(git rev-parse HEAD)
```

Workflow rilis hanya berjalan di `main` dan dipicu manual.

## 2. Jalankan workflow rilis

```zsh
gh workflow run release.yml --repo zaidanm16/rabbitlab
gh run list --repo zaidanm16/rabbitlab --workflow release.yml --limit 1
gh run watch --repo zaidanm16/rabbitlab --exit-status
```

Workflow membangun 5 image linux/amd64, membuat SBOM/provenance, memindai Trivy (non-blocking), publish ke GHCR public dengan tag commit `$SHA`, dan menulis digest di ringkasan run. Pastikan run `success` dan `headSha` sama dengan `$SHA`:

```zsh
gh run view --repo zaidanm16/rabbitlab --json status,conclusion,headSha \
  --jq '{status,conclusion,headSha}'
```

## 3. Ambil digest baru

```zsh
export SHA=$(git rev-parse HEAD)
for pkg in node go payment store migrations; do
  digest=$(gh api "user/packages/container/rabbitlab-$pkg/versions" \
    --jq ".[]|select(.metadata.container.tags|index(\"$SHA\"))|.name" | head -1)
  echo "$pkg=ghcr.io/zaidanm16/rabbitlab-$pkg@$digest"
done
```

Jika `$SHA` belum punya tag/versi di package (mis. run belum selesai atau commit salah), hasilnya kosong — tunggu run selesai dan cek `headSha`.

## 4. Promosikan digest di Git

Edit `gitops/images.json` untuk komponen yang berubah (minimal komponen terkait; untuk perubahan kontrak bersama sebaiknya promosikan semua komponen dari commit yang sama):

```json
{
  "node": "ghcr.io/zaidanm16/rabbitlab-node@sha256:...",
  "go": "ghcr.io/zaidanm16/rabbitlab-go@sha256:...",
  "payment": "ghcr.io/zaidanm16/rabbitlab-payment@sha256:...",
  "store": "ghcr.io/zaidanm16/rabbitlab-store@sha256:...",
  "migrations": "ghcr.io/zaidanm16/rabbitlab-migrations@sha256:..."
}
```

Tulis ulang kustomization, cek, lalu commit/push:

```zsh
python3 scripts/render-lke.py
python3 scripts/render-lke.py --check
git diff -- gitops/images.json platform/lke/apps/kustomization.yaml platform/lke/migrations/kustomization.yaml
git add gitops/images.json platform/lke/apps/kustomization.yaml platform/lke/migrations/kustomization.yaml
git commit -m "Promote <komponen> image digest"
git push origin main
```

Jangan mengedit digest hanya di `kustomization.yaml`; `render-lke.py --check` akan gagal di `task verify` kalau tidak sinkron dengan `gitops/images.json`.

## 5. Sinkronkan ke cluster

```zsh
source scripts/lab-env.sh
export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
export LAB_REVISION=$(git rev-parse HEAD)
task deploy -- apps
```

- `rabbitlab-apps` (automated selfHeal) akan me-roll Deployment yang image-nya berubah (`node`, `go`, `payment`, `store`).
- Jika digest **`migrations`** ikut berubah, nama Job berubah menjadi `migrate-<service>-<8 digit digest baru>`; sinkronkan juga:
  ```zsh
  task deploy -- migrations
  ```
- Jika hanya test/lokal atau perubahan `contracts` yang tidak memengaruhi image, tidak perlu rilis image.

## 6. Verifikasi

```zsh
rk -n rabbitlab rollout status deployment/store --timeout=180s
rk -n rabbitlab get deploy store -o jsonpath='{.spec.template.spec.containers[0].image}{"\n"}'
rk -n rabbitlab port-forward --address 127.0.0.1 svc/rabbitlab-nginx 18443:443
# terminal kedua:
curl --noproxy lab.jai-dev.work --resolve lab.jai-dev.work:18443:127.0.0.1 \
  -sS -o /dev/null -w 'HTTP %{http_code}\n' https://lab.jai-dev.work:18443/
```

Pastikan image pod sama dengan digest baru dan UI/API merespons. Jika `deploy` masih menunggu rollout lama, cek `rk -n argocd get application rabbitlab-apps`.

## 7. Rollback

Kembalikan nilai digest lama di `gitops/images.json` (dari `git show <commit-sebelumnya>:gitops/images.json`), jalankan `python3 scripts/render-lke.py`, commit/push, lalu `task deploy -- apps` (dan `migrations` bila perlu). Jangan mengandalkan tag mengambang; selalu pakai digest.
