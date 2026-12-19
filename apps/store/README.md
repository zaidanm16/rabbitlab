# Toko RabbitLab

React dan TypeScript. [Layout](src/styles.css) mengikuti [DESIGN.md](../../DESIGN.md). [Entrypoint](src/main.tsx) merutekan katalog `/`, produk `/produk/:sku`, keranjang `/keranjang`, konfirmasi `/checkout`, riwayat `/pesanan` dan detail `/pesanan/:id` berdasarkan pathname, [klien API](src/api.ts) memakai origin yang sama. [Nginx](nginx.conf) memuat ulang rute SPA dan menolak path /api untuk menghindari HTML palsu. Edge mengarahkan /api ke Kong.

Tampilan mengikuti arah Technical Field Catalog di [DESIGN.md](../../DESIGN.md): kertas hangat, tinta arang, aksen sinyal, Space Grotesk untuk display, dan Inter untuk body/angka. [motion.ts](src/motion.ts) menjalankan GSAP + ScrollTrigger dengan Lenis sebagai satu-satunya smooth-scroll engine di landing page; `prefers-reduced-motion: reduce` melewati seluruh animasi JavaScript sehingga state akhir langsung tampil, sementara animasi CSS timeline pesanan tetap berjalan. [Dropdown.tsx](src/Dropdown.tsx) adalah combobox kustom untuk urutan katalog dan status pesanan.

Session cookie diterbitkan Order. Keranjang dan payload pending tinggal di localStorage. Permintaan yang responsnya hilang memakai key dan payload yang sama. Detail menggunakan ETag, polling dan backoff sambil mempertahankan bukti terakhir. Frontend tidak menyimpan credential operator. [Lisensi aset](public/assets/README.txt), [Playwright](../../tests/browser.mjs) dan [screenshot](../../evidence/local/README.md).

Dari repo root, **npm --prefix apps/store ci --ignore-scripts** lalu **npm --prefix apps/store run build**. Untuk membuka SPA dengan backend nyata, jalankan **task local**.
