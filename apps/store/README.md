# Toko RabbitLab

React dan TypeScript. [Layout](src/styles.css) mengikuti [DESIGN.md](../../DESIGN.md). [Entrypoint](src/main.tsx) merutekan katalog `/`, produk `/produk/:sku`, keranjang `/keranjang`, konfirmasi `/checkout`, riwayat `/pesanan` dan detail `/pesanan/:id` berdasarkan pathname, [klien API](src/api.ts) memakai origin yang sama. [Nginx](nginx.conf) memuat ulang rute SPA dan menolak path /api untuk menghindari HTML palsu. Edge mengarahkan /api ke Kong.

Toko memakai Big Shoulders untuk karusel, Bricolage Grotesque untuk judul dan Inter untuk isi. [CatalogFeed](src/CatalogFeed.tsx) mengulang katalog saat mendekati bagian bawah, kecuali untuk pencarian dan favorit. [Dropdown.tsx](src/Dropdown.tsx) mengatur urutan katalog dan filter status. Favorit tersimpan di localStorage dengan kunci `rabbitlab.saved`. Pencarian memakai parameter `q` dan daftar favorit memakai `#favorit`. Animasi CSS pada setiap langkah perjalanan pesanan tetap berjalan saat pengurangan gerakan aktif.

Session cookie diterbitkan Order. Keranjang dan payload pending tinggal di localStorage. Permintaan yang responsnya hilang memakai key dan payload yang sama. Detail menggunakan ETag, polling dan backoff sambil mempertahankan bukti terakhir. Frontend tidak menyimpan credential operator. [Lisensi aset](public/assets/README.txt), [Playwright](../../tests/browser.mjs) dan [screenshot](../../evidence/local/README.md).

Dari repo root, **npm --prefix apps/store ci --ignore-scripts** lalu **npm --prefix apps/store run build**. Untuk membuka SPA dengan backend nyata, jalankan **task local**.

## Katalog dan gerakan

[Data produk](../../contracts/catalog.json) dibaca saat Order mulai. Migrasi Inventory menambahkan stok awal SKU baru tanpa menimpa stok yang sudah ada. Lingkungan lokal baru memuat semua 50 produk. Berkas WebP memakai nama SKU dalam huruf kecil. Sebelum publikasi, periksa izin penggunaan foto tambahan dari produsen dan peritel di [daftar sumber](public/assets/README.txt).

Lenis memperhalus gulir roda mouse ketika dialog tertutup. Karusel selalu bergeser otomatis setiap enam detik. Animasi CSS dan Lenis tetap berjalan meskipun pengurangan gerakan aktif di sistem. Galeri mengikuti produk terpilih pada deretan thumbnail. Keranjang memberi tahu pembeli ketika isi melampaui batas API sebanyak 20 jenis produk.
