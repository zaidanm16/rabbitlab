# Toko RabbitLab

React dan TypeScript. [Layout](src/styles.css) mengikuti [DESIGN.md](../../DESIGN.md). [Entrypoint](src/main.tsx) merutekan katalog, daftar dan detail berdasarkan pathname, [klien API](src/api.ts) memakai origin yang sama. [Nginx](nginx.conf) memuat ulang rute SPA dan menolak path /api untuk menghindari HTML palsu. Edge mengarahkan /api ke Kong.

Session cookie diterbitkan Order. Keranjang dan payload pending tinggal di localStorage. Permintaan yang responsnya hilang memakai key dan payload yang sama. Detail menggunakan ETag, polling dan backoff sambil mempertahankan bukti terakhir. Frontend tidak menyimpan credential operator. [Lisensi aset](public/assets/README.txt), [Playwright](../../tests/browser.mjs) dan [screenshot](../../evidence/local/README.md).

Dari repo root, **npm --prefix apps/store ci --ignore-scripts** lalu **npm --prefix apps/store run build**. Untuk membuka SPA dengan backend nyata, jalankan **task local**.
