---
version: alpha
name: RabbitLab
description: Katalog periferal dengan foto produk asli dan checkout simulasi.
colors:
  canvas: "#F5F5F7"
  paper: "#FFFFFF"
  ink: "#1D1D1F"
  secondary: "#59595F"
  line: "#E0E0E0"
  primary: "#0066CC"
  on-primary: "#FFFFFF"
  primary-hover: "#005AB5"
  focus: "#0071E3"
  console: "#272729"
  raised: "#333337"
  console-ink: "#FFFFFF"
  console-secondary: "#C8C8CE"
  console-focus: "#2997FF"
  complete: "#096348"
  pending: "#82500B"
  failed: "#A42932"
rounded:
  control: 6px
  card: 18px
  pill: 999px
spacing:
  gutter: 24px
  section: 44px
motion:
  feedback:
    duration: 140ms
    timingFunction: ease-out
---

# RabbitLab · Periferal meja kerja

Acuan visual adalah [Apple DESIGN.md dari VoltAgent](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/apple/DESIGN.md). RabbitLab mengadopsi penekanan pada fotografi produk, bidang putih dan abu muda, panel arang, hierarki huruf yang rapat, serta tombol kapsul biru. Navigasi, identitas RabbitLab, ringkasan belanja, dan timeline mengikuti kebutuhan toko simulasi ini.

## Katalog dan checkout

- Gunakan seluruh lebar halaman dengan jarak tepi 24 px di desktop dan 14 px di ponsel. Gunakan header tipis dengan identitas RabbitLab, Produk, Pesanan, dan jumlah barang di keranjang.
- Adaptasi referensi Awwwards menggunakan galeri sederhana dari Almada Label, fokus pada satu produk dan aksi langsung dari OKAPA, serta pengelompokan berdasarkan aktivitas dari Logitech G The 360° Racing Studio.
- Filter Semua, Mengetik, Navigasi, dan Audio hanya mengubah produk yang ditampilkan. Pertahankan isi dan total keranjang saat beralih filter. Header tetap terlihat saat menggulir. Saat area konten mencapai 1052 px, tampilkan keranjang di kolom kanan di samping produk sekunder.
- Tampilkan Apple Magic Keyboard pada panel arang. Tampilkan Logitech MX Master 3S dan Audio-Technica ATH-M50 pada kartu putih. Foto dipertahankan utuh di bidang gambar, dengan sumber dan lisensi di [kredit aset](apps/store/public/assets/README.txt).
- Seluruh antarmuka memakai font sans-serif sistem atau Inter lokal, termasuk nomor pesanan, kuantitas, waktu, dan detail peristiwa. Pertahankan bidang foto yang lapang. Gunakan biru untuk aksi, tautan, dan fokus. Hijau, amber dan merah memberi informasi status bersama teks dan ikon.
- Harga dan jumlah tersedia berasal dari API lab. SKU internal, harga simulasi, dan stok awal tetap memakai identitas dataset yang sama. Keranjang menampilkan thumbnail, kuantitas, subtotal, dan total. Aksi checkout menampilkan bahwa pembayaran disimulasikan dan tidak ada uang yang ditarik.
- Tahan isi keranjang selama submit. Retry setelah respons tidak pasti memakai key dan payload lama. Setelah HTTP 202, detail menampilkan bukti dari backend.

## Pesanan dan aksesibilitas

- Detail menempatkan struk di samping timeline arang di layar lebar. Pisahkan status pembayaran, stok, dan notifikasi. Gunakan nomor pesanan yang bisa disalin, waktu WIB, dan harga rupiah. Timeline memakai event aktual dengan waktu kejadian dan waktu diterima bila berbeda.
- Setiap langkah Perjalanan pesanan muncul berurutan dengan animasi penanda dan garis penghubung. Pertahankan langkah lama saat polling.
- Daftar pesanan mendukung pencarian nomor, filter status, pagination, keadaan kosong dan gagal. Detail dapat dimuat ulang. Akses lintas sesi memperlihatkan pesan generik.
- Fokus terlihat, target sentuh minimum 44 px, feedback memakai aria-live, dan drawer mendukung Escape serta fokus kembali. Saat hover atau fokus di kartu, naikkan kartu 4 px dan perbesar foto 3,5% tanpa mengubah tata letak. Animasi kartu dan Perjalanan pesanan tetap aktif saat prefers-reduced-motion diatur ke reduce. Transisi tombol mengikuti preferensi sistem. Pada layar kecil, susun kartu dan detail satu kolom.
- Simpan bukti Playwright untuk viewport 320, 390, 768 dan 1440 px. Uji aset tampil, checkout, perubahan kuantitas, timeout, reload, dan isolasi sesi.
