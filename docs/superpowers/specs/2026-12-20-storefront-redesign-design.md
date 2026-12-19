# Redesign total storefront RabbitLab — Technical Field Catalog

## Arah yang dipilih

Dari tiga usulan (Technical Field Catalog, Night Bench, Paper Receipt), dipilih **A · Technical Field Catalog**.

## Intent dan why

RabbitLab adalah toko periferal simulasi yang memperlihatkan pesanan dari checkout sampai event dan notifikasi. Storefront sekarang meminjam bahasa visual Apple/putih-biru dan belum punya identitas sendiri. Redesign total ini menjadikan toko sebagai **katalog lapangan teknis**: periferal diperlakukan seperti spesimen kerja bernomor, sementara alur pesanan diperlihatkan seperti jejak operasi (receipt + timeline event). Tujuannya: identitas yang khas, foto produk tetap jujur, dan alur belanja tetap jelas.

## Goals

- Identitas visual baru yang tidak lagi meniru Apple DESIGN.md: arah "Technical Field Catalog" dengan warna kertas hangat, tinta arang, aksen oranye sinyal, tipografi Space Grotesk + Inter, nomor indeks spesimen, garis ukur, dan bahasa struk/telemetry.
- Hero pertama yang lengkap di satu layar (1440×900), memakai produk unggulan Apple Magic Keyboard sebagai spesimen 01 di bidang arang, dengan headline yang menyebut kategori dan pembeli, satu fakta konkret, dan satu CTA utama.
- Katalog yang tetap fungsional: pencarian, filter aktivitas, urutan harga, keranjang samping, galeri produk, tombol tambah, dan seluruh alur checkout.
- Motion GSAP + satu smooth-scroll engine (Lenis), dengan entrance hero, reveal judul per kata, satu momen type-led "jejak pesanan", dan micro-interaction hover/focus; tanpa animasi yang mengganggu fungsi.
- Semua halaman (produk, keranjang, checkout, pesanan, detail pesanan) memakai sistem visual yang sama.
- Aksesibilitas dan kontrak fungsional tetap: keyboard, fokus terlihat, target sentuh 44px, ARIA, print receipt, `prefers-reduced-motion`, isolasi sesi, idempotency, ETag, dan error states.
- Aset jujur: hanya 7 foto produk asli yang sudah ada (kredit CC BY di footer/README); tidak ada fake customer, testimonial, logo partner, atau angka karangan.

## Non-goals / anti-goals

- Tidak mengubah backend, kontrak API, harga, stok, SKU, atau aturan bisnis.
- Tidak menambah produk, ulasan, pelanggan, atau klaim bisnis fiktif.
- Tidak memakai Three.js/WebGL shader: ini product/catalog page dengan foto asli, bukan render 3D.
- Tidak memakai dua smooth-scroll engine; Lenis satu-satunya.
- Tidak menyalin kode, copy, atau aset situs referensi.
- Tidak menghapus fungsi yang sudah diuji; test Playwright diperbarui hanya untuk ekspektasi visual/selector baru yang disengaja, bukan untuk mengurangi cakupan perilaku.

## Constraints

- Stack tetap React 19 + Vite 6 + TypeScript, di dalam `apps/store`.
- Aset yang tersedia: 7 foto produk (`kei-75`, `orbit-mini`, `loop-studio`, `magic-mouse`, `magic-pad`, `model-m`, `pods-pro`), Inter 400/600, Space Grotesk 600, IBM Plex Mono (tidak dipakai di UI baru). Kredit aset di `apps/store/public/assets/README.txt`.
- `prefers-reduced-motion: reduce`: Lenis dan GSAP ScrollTrigger tidak dijalankan, state akhir langsung tampil; micro-animation timeline tetap dapat berjalan sesuai test yang ada saat ini (test akan ditinjau ulang saat implementasi).
- Test Playwright yang ada akan disesuaikan untuk warna/selector/animasi baru, tetapi semua skenario fungsional dipertahankan.

## Keputusan visual

- **Page type:** `product` · **site-kind:** `tech` (hardware/periferal) · `<html data-type="product">`.
- **Palet:**
  - canvas `#EFEADF` (kertas hangat)
  - surface `#FAF7EF`
  - ink `#171915`
  - muted `#5C5B52`
  - line `#CFC8B8`
  - signal `#E4521B` (oranye sinyal, teks di atasnya `#1A130D`)
  - graphite `#1D1F1C`
  - success `#166048`, warning `#8A5200`, error `#A3312A`, focus `#0B5FD7` (di latar gelap `#FF8A4C`)
- **Tipografi:** Space Grotesk 600 untuk display/h1–h3; Inter 400/600 untuk body, label, harga, dan angka tabular; tanpa monospace.
- **Bentuk:** sudut kontrol 6px, panel 14px, pill untuk CTA utama saja; garis tipis 1px, permukaan datar, tanpa glass/gradient blob.
- **Hero focal asset:** `apple/kei-75.avif` (Apple Magic Keyboard) sebagai spesimen 01 di panel arang, dengan garis ukur, label kategori, harga, dan CTA; foto utuh/dipotong dengan rasio yang disengaja, bukan di dalam kartu abu-abu.
- **Sections halaman toko:**
  1. Hero satu layar (spesimen 01 + headline + CTA + ringkasan "7 perangkat / satu alur pesanan").
  2. Index periferal: filter aktivitas, pencarian, urutan, featured chapter + grid spesimen bernomor; keranjang samping sticky di desktop; tetap satu section per layar.
  3. Jejak pesanan (type-led + receipt/timeline event names nyata dari `messages`: order.created → inventory.reserved → payment.captured → … → notification.delivered) sebagai momen utama kedua; bukan angka/testimoni karangan.
  4. Footer dengan kredit aset dan tautan.
- **Halaman lain:** detail produk sebagai lembar spesimen; keranjang/checkout sebagai ringkasan struk; daftar & detail pesanan dengan timeline arang yang sama.

## Motion narrative

- Engine: **GSAP + ScrollTrigger** dan **Lenis** (satu-satunya smooth scroll); tidak ada Locomotive/Three.js.
- Hero entrance sekali saat load: headline per kata dengan nama aksesibel utuh, foto/spesimen masuk terukur, CTA langsung dapat dipakai.
- Reveal bagian: heading per kata + garis ukur/indeks; satu momen type-led di section Jejak Pesanan (scroll-linked halus, bukan scroll-jacking).
- Micro CSS: hover kartu terangkat 2px + foto scale 1.025, tombol step/press, focus ring instan, dropdown/timeline tetap sesuai perilaku lama.
- Reduced motion: Lenis/ScrollTrigger dilewati dan state akhir langsung terlihat; CSS timeline lama tetap aman.
- Cleanup: destroy Lenis/ScrollTrigger dan hentikan frame saat unmount/hidden.

## Copy dan aset

- Bahasa Indonesia, kalimat pendek, tanpa kata slop seperti "solusi", "revolusioner", "seamless".
- H1 hero menyebut kategori dan pembeli: "Periferal meja kerja untuk operator yang teliti." (dapat disesuaikan saat implementasi).
- Semua harga, stok, nama, deskripsi, dan SKU berasal dari API/katalog; tidak ada klaim baru.
- Ikon antarmuka memakai set ikon garis yang konsisten (Solar/Iconify bila tersedia offline; jika tidak, ikon garis sederhana yang sudah ada dipertahankan) tanpa ilustrasi produk buatan sendiri.
- Kredit foto tetap di `public/assets/README.txt` dan satu baris footer.

## Rencana validasi

- `npm --prefix apps/store run build`
- `task test-ui` / Playwright empat viewport (320, 390, 768, 1440) termasuk reduced-motion, axe bila tersedia, print receipt, checkout/idempotency, dan skenario operator.
- Cek manual: 1024 dan 820 lebar, overflow horizontal, kontras teks, fokus keyboard, no-JS/awal render.
- Update `DESIGN.md` dan bukti screenshot `evidence/local/...`.

## Yang tersisa untuk builder

- Detail komponen React (pemecahan komponen, hook Lenis/GSAP, utilitas split kata aksesibel) dan CSS.
- Penyesuaian spesifik test Playwright yang bergantung pada warna/selector lama.
- Pemilihan ikon garis yang tersedia offline.
