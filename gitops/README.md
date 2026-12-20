# GitOps RabbitLab

Sumber kebenaran ada di Git. `gitops/bootstrap.yaml` membuat AppProject `rabbitlab-gitops` dan Application root `rabbitlab-root`; root menyinkronkan `gitops/argocd/` yang berisi AppProject `rabbitlab` dan tujuh Application fase (`access`, `state`, `topology`, `migrations`, `apps`, `edge`, `backup`). Root memakai automated sync + selfHeal dengan prune mati.

| Aplikasi | Path | Sinkronisasi | Gerbang |
|---|---|---|---|
| rabbitlab-access | platform/lke/access | manual via `task deploy -- access` | SecretSynced per VaultStaticSecret |
| rabbitlab-state | platform/lke/state | manual | RabbitMQ AllReplicasReady serta CNPG Ready |
| rabbitlab-topology | platform/lke/topology | manual | Kondisi Ready tiap CR, lalu inspeksi anggota queue |
| rabbitlab-migrations | platform/lke/migrations | manual; nama Job berversi dari digest image | Job Complete |
| rabbitlab-apps | platform/lke/apps | automated + selfHeal | Deployment Available |
| rabbitlab-edge | platform/lke/edge | automated + selfHeal | Gateway Programmed dan HTTPRoute Accepted |
| rabbitlab-backup | platform/lke/backup | automated + selfHeal | CronJob dan PVC backup siap |

Digest image aplikasi dicatat di [images.json](images.json). `scripts/render-lke.py` menulis override image ke `kustomization.yaml` fase `apps` dan `migrations`, sehingga `task render-platform`/`task verify` gagal jika digest di kustomization tidak sesuai dengan `images.json`. Tutorial rilis lengkap ada di [bab 13](../docs/runbooks/13-rilis-image.md). Promosi:

```bash
# 1. perbarui digest di gitops/images.json (idealnya lewat PR)
task render-platform
# 2. commit dan push; edge/apps tersinkron otomatis, fase lain disinkronkan manual:
source scripts/lab-env.sh
export RABBITLAB_APPLY="$LAB_CLUSTER_ID:$LAB_SYSTEM_UID"
export LAB_REVISION=$(git rev-parse HEAD)
task deploy -- access
```

Bootstrap pertama kali di cluster yang sudah memiliki Argo CD:

```zsh
source scripts/lab-env.sh
rk apply -f gitops/bootstrap.yaml
```

`scripts/sync-lke.sh` tidak lagi membuat Application dari skrip; ia hanya memicu sync Application yang sudah ada ke commit yang ditinjau dan menunggu gerbang readiness. Prune otomatis mati. Inventory replicas milik HPA diabaikan lewat `ignoreDifferences`. Nama Job migrasi memakai sufiks 8 karakter digest image migrations (`migrate-<service>-<suffix>`) agar perubahan image membuat Job baru dan tidak gagal karena field Job immutable. Hapus hanya Application/CR yang pemilik dan dampaknya sudah diperiksa dalam [prosedur penutupan](../docs/runbooks/08-penutupan.md).
