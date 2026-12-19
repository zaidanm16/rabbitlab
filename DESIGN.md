---
version: alpha
name: RabbitLab
description: Katalog lapangan periferal dengan foto produk asli, alur belanja, dan jejak pesanan.
colors:
  canvas: "#EFEADF"
  surface: "#FAF7EF"
  ink: "#171915"
  secondary: "#5C5B52"
  line: "#CFC8B8"
  signal: "#E4521B"
  on-signal: "#1A130D"
  signal-text: "#9C3209"
  signal-hover: "#F06A35"
  graphite: "#1D1F1C"
  graphite-raised: "#2A2D28"
  graphite-ink: "#FAF7EF"
  graphite-secondary: "#C8C2B4"
  graphite-focus: "#FF8A4C"
  complete: "#166048"
  pending: "#8A5200"
  failed: "#A3312A"
  focus: "#0B5FD7"
  hover-fill: "#F7E4D8"
typography:
  display:
    fontFamily: "Space Grotesk"
    weight: 600
  body:
    fontFamily: Inter
    weights: [400, 600]
rounded:
  control: 6px
  panel: 14px
  pill: 999px
spacing:
  gutter: 24px
  section: 72px
motion:
  feedback:
    duration: 180ms
    timingFunction: ease-out
  scroll:
    engine: Lenis
    choreography: "GSAP + ScrollTrigger"
---

# RabbitLab · Technical Field Catalog

RabbitLab memakai identitas **katalog lapangan teknis**: periferal meja kerja diperlakukan sebagai spesimen bernomor di atas kertas hangat, sementara pesanan diperlihatkan sebagai jejak operasi. Sistem ini tidak lagi meminjam bahasa visual putih-biru; warna, tipografi, garis ukur, dan ritme motion berasal dari katalog ini sendiri.

## Prinsip visual

- **Kertas hangat, tinta arang, oranye sinyal.** Latar `#EFEADF`, permukaan `#FAF7EF`, tinta `#171915`, garis `#CFC8B8`, aksen sinyal `#E4521B`. Bidang grafit `#1D1F1C` dipakai untuk hero spesimen dan pita Jejak pesanan; di sana teks memakai `#FAF7EF` dan aksen `#FF8A4C`.
- **Tipografi.** Space Grotesk 600 untuk display dan judul; Inter 400/600 untuk body, label, harga, tombol, dan angka tabular. Tidak ada font monospace di UI; nama event dan nomor spesimen memakai Inter dengan jarak huruf dan `font-variant-numeric: tabular-nums`.
- **Bentuk.** Sudut kontrol 6 px, panel 14 px, garis tipis 1 px, permukaan datar tanpa glass atau gradient dekoratif. Kapsul hanya untuk CTA utama (tambah di hero, tambah di galeri/detail, checkout, buat pesanan).
- **Garis ukur dan indeks.** Setiap spesimen punya indeks `01–07` dan label `№`; hero memakai garis ukur bertick dan label SKU. Hanya memakai data katalog/API nyata: tidak ada angka, ulasan, testimoni, logo mitra, atau klaim baru.
- **Aset jujur.** Tujuh foto produk asli berlisensi CC BY di `apps/store/public/assets`, dengan sumber dan lisensi di [kredit aset](apps/store/public/assets/README.txt). Kredit tampil di footer dan file tersebut. Tidak ada ilustrasi produk buatan sendiri.
- **Ikon.** Ikon garis sederhana bawaan 24 px untuk navigasi, aktivitas, status, dan salin; tidak memakai font ikon atau gambar eksternal.

## Halaman dan urutan section

- **Header** tipis dan sticky: tanda RabbitLab, tautan Produk/Pesanan, dan tombol keranjang dengan jumlah barang. Latar kanvas, garis bawah 1 px.
- **Hero (satu layar penuh di 1440×900)** di atas pita grafit: label `Spesimen 01 / 07`, H1 "Periferal meja kerja untuk operator yang teliti.", foto Apple Magic Keyboard utuh sebagai spesimen 01 dengan indeks besar dan garis ukur, nama/kategori/deskripsi/harga/ketersediaan dari API, tombol Tambah, dan tautan indeks ke `#katalog`.
- **Indeks periferal (`#katalog`)** di kertas hangat: header section bernomor (`02 / Indeks periferal`), pencarian, filter aktivitas (Semua, Mengetik, Navigasi, Audio), urutan (Rekomendasi, Harga terendah, Harga tertinggi), hitungan hasil, grid kartu spesimen bernomor, serta keranjang samping sticky saat area konten mencapai 1052 px. Saat mencari atau mengurutkan harga, semua hasil memakai grid yang sama dan hero tidak ditampilkan; saat kembali ke default, hero dan enam kartu lain tampil.
- **Jejak pesanan** di pita grafit: heading "Setiap pesanan meninggalkan jejak.", penjelasan alur, tautan ke `/pesanan`, dan rel lima event nyata dari katalog pesan (`order.created.v1`, `inventory.reserved.v1`, `payment.captured.v1`, `order.completed.v1`, `notification.delivered.v1`) plus catatan cabang (`inventory.rejected.v1`, `payment.declined.v1`, `notification.delayed.v1`).
- **Footer** kertas: identitas, Produk, Keranjang, Pesanan, Kredit foto, dan satu baris keterangan lisensi foto.
- **Detail produk** (`/produk/:sku`) adalah lembar spesimen: foto berbingkai di kiri, indeks/SKU, judul, deskripsi, harga, stok, tombol Tambah, tautan keranjang, dan dua `<details>` (Informasi produk, Stok dan pembayaran).
- **Keranjang, checkout, dan pesanan** memakai panel struk/nota: keranjang samping di katalog, halaman `/keranjang`, konfirmasi terpisah `/checkout`, daftar `/pesanan`, dan detail `/pesanan/:id` dengan struk terang di samping timeline arang.

## Motion

- **Engine:** GSAP + ScrollTrigger untuk koreografi; **Lenis** satu-satunya smooth-scroll engine. Tidak ada Locomotive Scroll atau Three.js/WebGL.
- **Hero:** kata H1 muncul berurutan dari balik mask (nama aksesibel utuh lewat teks `sr-only`, kata visual `aria-hidden`), foto spesimen masuk dari kanan, info produk dan meta menyusul; tombol tetap dapat difokuskan dan diklik selama animasi.
- **Section:** heading section memakai reveal per kata saat masuk viewport; paragraf pendukung dan tautan memakai `data-reveal`; rel Jejak pesanan mengungkap item berurutan dan garis sinyal tumbuh mengikuti scroll (scrub halus, bukan scroll-jacking).
- **Micro-interaction CSS 180 ms ease-out:** kartu terangkat 2 px dengan tepi sinyal dan bayangan halus; foto membesar 1.025 di dalam bingkai; kontrol memakai isian `#F7E4D8`, tinta `#171915`, tepi `#E4521B`, dan cincin 1 px; tombol utama menyala ke `#F06A35` dan menekan 1 px saat aktif; opsi menu dan `<details>` memakai garis kiri sinyal.
- **Reduced motion:** `prefers-reduced-motion: reduce` melewati Lenis, ScrollTrigger, reveal heading, dan entrance hero sehingga state akhir langsung tampil. Animasi CSS langkah timeline pesanan (`step-enter`, `step-mark`, `step-connect`) tetap berjalan sesuai kontrak pengujian. Transisi tombol/tautan/input dinonaktifkan.
- **Cleanup:** Lenis dihentikan dan dihancurkan, ticker GSAP dilepas, ScrollTrigger dibersihkan, dan `lockScroll` menghentikan Lenis saat drawer/galeri terbuka; frame berhenti saat dokumen tersembunyi.

## Interaksi dan fungsionalitas

- Pencarian nama/kategori/SKU bekerja bersama filter aktivitas dan urutan harga. Nama produk menuju halaman detail; foto membuka galeri.
- Filter aktivitas hanya mengubah produk yang tampil; isi dan total keranjang tetap. Keranjang tersedia di setiap halaman dan mempertahankan jumlah hingga 20 unit per SKU.
- Galeri (`dialog`) mempertahankan filter aktif saat berpindah foto dengan panah/thumbnail; Escape menutup dan mengembalikan fokus ke tombol foto; harga, ketersediaan, dan isi keranjang sama dengan katalog. Opsi lepas dari pilihan sebelumnya tetap fokus keyboard.
- Dropdown kustom yang sama dipakai untuk Urutkan dan Status: panah/Home/End memindahkan sorotan, Enter/spasi memilih, Escape menutup. Sorotan keyboard dan hover memakai isian/tepi sinyal yang sama.
- Checkout memakai tinjauan terpisah (`/checkout`), menahan payload dan kunci idempotensi selama respons belum pasti; retry memakai key yang sama; setelah HTTP 202 detail menampilkan bukti backend. Pembayaran disimulasikan dan keterangan tersebut tampil di keranjang/checkout.
- Tombol Beli lagi menambahkan isi pesanan selesai ke keranjang hingga 20 unit per SKU dengan harga katalog terkini.

## Pesanan, aksesibilitas, dan cetak

- Detail pesanan menempatkan struk (status, nomor salin, baris harga, total, notifikasi/inbox) di samping timeline arang saat lebar cukup; pada layar lebih sempit menjadi satu kolom. Timeline memakai event aktual, waktu kejadian dan waktu diterima bila berbeda, serta tetap mempertahankan langkah lama saat polling.
- Daftar pesanan mendukung pencarian nomor, filter status, paginasi, keadaan kosong/gagal, dan isolasi sesi; detail dapat dimuat ulang dan sesi lain mendapat pesan generik.
- Fokus terlihat 3 px (`#0B5FD7` di terang, `#FF8A4C` di grafit), target sentuh minimal 44 px, feedback memakai `aria-live`/`role=status`, drawer dan galeri mendukung Escape serta pengembalian fokus. Kontras teks memenuhi WCAG AA pada palet di atas.
- Pada layar kecil, kartu, detail produk, keranjang, checkout, dan timeline disusun satu kolom tanpa overflow horizontal; gutter menyusut dari 24 px ke 14 px.
- `@media print` menyembunyikan header, footer, aksi, notifikasi, dan timeline; hanya struk yang tampil dengan judul "RabbitLab · Struk simulasi".
- Bukti Playwright disimpan untuk viewport 320, 390, 768, dan 1440 px, termasuk aset termuat, fokus keyboard, hover, galeri, filter, urutan, pencarian, keranjang, checkout, idempotensi, reload, isolasi sesi, dan mode cetak.
