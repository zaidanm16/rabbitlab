# Matriks kompatibilitas

Verifikasi artefak pada 19 Desember 2026 WIB. Profil render memakai Kubernetes 1.36.0 dan cluster LKE aktif berjalan pada 1.36.8 di `id-cgk`. Semua chart dan manifest di [packages.json](../platform/packages.json) sudah dicocokkan dengan indeks upstream: memakai versi terbaru yang tidak deprecated; Grafana dan Tempo pindah ke repo `grafana-community`, kube-state-metrics diperbarui ke 9.2.0, dan Gateway API ke v1.7.1. Akses GET LKE versions tanpa token mengembalikan 401; minor dan SKU aktual diverifikasi manual di Cloud Manager. Baca versi dan SKU di Cloud Manager sebelum Terraform atau bootstrap.

| Paket | Chart/release | appVersion | Sumber | Status |
|---|---|---|---|---|
| argo | 10.20.12 | v3.6.6 | [Sumber](https://argoproj.github.io/argo-helm) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| cert-manager | v1.22.0 | v1.22.0 | [Sumber](https://charts.jetstack.io) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| vault | 0.35.0 | 2.2.2 | [Sumber](https://helm.releases.hashicorp.com) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| porkbun-webhook | 2.0.12 | 2.0.12 | [Sumber](https://octabits-io.github.io/cert-manager-webhook-porkbun) | Terpasang via bootstrap LKE; solver DNS-01 Let's Encrypt |
| vso | 2.0.0 | 2.0.0 | [Sumber](https://helm.releases.hashicorp.com) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| cnpg | 0.30.0 | 1.31.0 | [Sumber](https://cloudnative-pg.github.io/charts) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| keda | 2.21.2 | 2.21.2 | [Sumber](https://kedacore.github.io/charts) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| ngf | 2.9.2 | 2.9.2 | [Sumber](https://github.com/nginx/nginx-gateway-fabric/releases/tag/v2.9.2) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| victoria-metrics | 0.53.0 | v1.158.0 | [Sumber](https://victoriametrics.github.io/helm-charts) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| victoria-logs | 0.13.15 | v1.56.0 | [Sumber](https://victoriametrics.github.io/helm-charts) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| tempo | 3.2.2 | 3.1.2 | [Sumber](https://grafana-community.github.io/helm-charts) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| alloy | 1.17.0 | v1.23.0 | [Sumber](https://grafana.github.io/helm-charts) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| alerts | 0.55.0 | v1.158.0 | [Sumber](https://victoriametrics.github.io/helm-charts) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| grafana | 15.5.0 | 13.4.0 | [Sumber](https://grafana-community.github.io/helm-charts) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| kube-state-metrics | 9.2.0 | 2.21.0 | [Sumber](https://prometheus-community.github.io/helm-charts) | Terpasang via bootstrap LKE; belum direkonsiliasi Argo CD |
| gateway-api | v1.7.1 | — | [Manifest](https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.7.1/standard-install.yaml) | Terpasang di LKE 776683; SHA256 dan CRD diperiksa |
| rabbitmq-cluster | v2.23.3 | — | [Manifest](https://github.com/rabbitmq/cluster-operator/releases/download/v2.23.3/cluster-operator.yml) | Terpasang di LKE 776683; SHA256 dan CRD diperiksa |
| rabbitmq-topology | v1.20.6 | — | [Manifest](https://github.com/rabbitmq/messaging-topology-operator/releases/download/v1.20.6/messaging-topology-operator-with-certmanager.yaml) | Terpasang di LKE 776683; SHA256 dan CRD diperiksa |

Pengujian lokal memakai RabbitMQ 4.2.2-management; cluster LKE 776683 memakai RabbitMQ 4.4.2-management (digest `sha256:11828a84...b2fd09`), karena startup probe operator 2.23.3 membutuhkan endpoint `/api/health/checks/reached-target-cluster-size` pada RabbitMQ 4.2.4+. PostgreSQL 17 dikelola CNPG 1.31.0 dan 3/3 instance Ready. Versi patch PostgreSQL yang dipilih digest manajemen CNPG dicatat sesudah reconciliation. [Lock upstream](../platform/upstream.lock.json) mencatat SHA256 paket serta image manifest linux/amd64 hasil registry. Image aplikasi dipublikasikan public di GHCR dari workflow rilis commit `0570c8e` dan digest-nya dicatat di [gitops/images.json](../gitops/images.json). Target preflight memerlukan tiga node amd64. Untuk platform arsitektur lain, ulangi proses resolver dan verifikasi image serta toolchain.

| Area | Pin | Bukti |
|---|---|---|
| Node dan TS | Node 26.13.1, Fastify 5.12.10, TypeScript 5.9.3, amqplib 0.10.9, pg 8.23.1 | [Lock Node](../apps/node/package-lock.json), tes lintas bahasa dan AMQPS |
| React | React 19.2.5, Vite 6.4.6, Playwright 1.61.1 | [Lock toko](../apps/store/package-lock.json), build dan browser |
| Go | Go 1.25.11 untuk build, chi 5.2.3, pgx 5.6.0, amqp091-go 1.10.0 | [go.mod](../apps/go/go.mod), [go.sum](../apps/go/go.sum), race test |
| Rust | Rust 1.96 untuk build, Axum 0.8.9, Lapin 2.5.5, SQLx 0.8.6 | [Cargo.lock](../apps/payment/Cargo.lock), contract test dan simulator |
| Terraform | 1.14.7, Linode provider 4.11.0 | [Provider lock](../infra/terraform/lke/.terraform.lock.hcl) |
| CLI lokal | Task 3.55.0, kubectl 1.37.2, Helm 4.3.0, Python 3.14 | kubectl untuk LKE mengikuti version-skew minor server. OpenSSL digunakan untuk CA lab. |

Manifest lab memakai Gateway/HTTPRoute v1, NginxProxy v1alpha2, RabbitMQ v1beta1, CNPG v1, KEDA v1alpha1, VSO v1beta1, cert-manager v1 dan Argo CD v1alpha1. **task render-platform** memverifikasi checksum dan schema CRD yang dirender. Validasi server-side, status webhook dan actual managed patch dilakukan setelah akses LKE berizin. Kandidat yang tidak lolos saat render harus ditinjau bersama package upstream sebelum mengubah minor.

Sumber resmi versi dan batas dukungan. [LKE versioning](https://techdocs.akamai.com/cloud-computing/docs/lke-versioning-and-life-cycle-policy), [NGF](https://docs.nginx.com/nginx-gateway-fabric/), [CNPG](https://cloudnative-pg.io/docs/), [KEDA RabbitMQ scaler](https://keda.sh/docs/2.21/scalers/rabbitmq-queue/), [RabbitMQ quorum](https://www.rabbitmq.com/docs/quorum-queues), [Terraform provider](https://registry.terraform.io/providers/linode/linode/4.11.0/docs). Pemeriksaan dokumentasi dan registry dilakukan 19 Desember 2026 WIB.
