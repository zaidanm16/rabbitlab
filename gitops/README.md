# Promosi GitOps

Sumber Application adalah direktori Kustomize di [profil LKE](../platform/lke). [Generator Application](../scripts/gitops.py) memasang repo, commit SHA utuh dan digest dari hasil workflow yang ditinjau. [AppProject](../scripts/gitops.py) hanya mengizinkan repo yang dipilih, target rabbitlab dan kind yang diperlukan. Parent Application tidak dipakai. Fase dilanjutkan oleh skrip setelah rekonsiliasi dan readiness yang relevan.

| Aplikasi | Path | Gerbang |
|---|---|---|
| rabbitlab-access | platform/lke/access | SecretSynced per VaultStaticSecret |
| rabbitlab-state | platform/lke/state | RabbitMQ AllReplicasReady serta CNPG Ready |
| rabbitlab-topology | platform/lke/topology | Kondisi Ready tiap CR, lalu inspeksi anggota queue |
| rabbitlab-migrations | platform/lke/migrations | Job Complete |
| rabbitlab-apps | platform/lke/apps | Deployment Available |
| rabbitlab-edge | platform/lke/edge | Gateway Programmed dan HTTPRoute Accepted |

Contoh render AppProject di terminal tanpa akses Kubernetes.

~~~bash
python3 scripts/gitops.py project --repo https://github.com/example/rabbitlab.git \
  --revision 0123456789abcdef0123456789abcdef01234567
~~~

[Contoh digest](images.json.example) sengaja gagal validasi sampai diganti dengan digest yang benar. Utamakan promosi lewat PR yang mencatat image digest, migrasi, bukti scan, dan commit baru. Jika HTTP/consumer bermasalah, pin digest sebelumnya yang kompatibel, review dan sync. Prune otomatis mati. Inventory replicas milik HPA. Hapus hanya Application/CR yang pemilik dan dampaknya sudah diperiksa dalam [prosedur penutupan](../docs/runbooks/08-penutupan.md).
