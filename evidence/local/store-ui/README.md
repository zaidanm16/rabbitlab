# Pemeriksaan UI RabbitLab

Pengujian menggunakan build produksi, Chromium lokal, API Order, PostgreSQL dan RabbitMQ lokal. [Skenario Playwright](../../../tests/browser.mjs) menerima lokasi `axe.min.js` melalui `AXE_SCRIPT`. Versi axe-core yang digunakan 4.14.1 dengan tag wcag2a, wcag2aa dan wcag21aa. Pemeriksaan otomatis ini tidak menggantikan audit aksesibilitas manual dengan pembaca layar.

[Katalog desktop](catalog-1440.png) · [Katalog ponsel](catalog-390.png) · [Galeri](gallery-390.png) · [Produk](product-1440.png) · [Keranjang](cart-390.png) · [Checkout](checkout-390.png) · [Pesanan](orders-320.png) · [Struk](order-1440.png)

## Fungsi dan akses

- R-02 PASS. Teks UI menggunakan tanda baca biasa.
- R-03 PASS. Katalog diuji pada 17 lebar dari 320 sampai 1920 px. Playwright memeriksa luapan pada empat ukuran dan zoom 200%.
- R-17 PASS. Harga, jumlah dan stok berasal dari API dan keranjang pengguna.
- R-18 PASS. Tidak ada testimoni atau penilaian buatan.
- R-23 PASS. Foto produk memiliki [kredit dan lisensi](../../../apps/store/public/assets/README.txt). Identitas kelinci dipertahankan.
- R-24 PASS. Navigasi produk, pesanan, keranjang dan kredit membuka tujuan masing-masing.
- R-25 PASS. Pemeriksaan kontras otomatis pada tujuh tampilan tidak melaporkan pelanggaran.
- R-26 PASS. Pencarian, dropdown, jumlah, galeri, pilihan pelengkap, checkout dan pembelian ulang menghasilkan perubahan yang diuji.
- R-27 PASS. Tes menunda respons katalog, mengembalikan 503, mencoba ulang dan memulihkan hasil kosong.
- R-28 PASS. Rincian produk menjelaskan perangkat dan transaksi tanpa bagian FAQ umum.
- R-32 PASS. Tab mencapai tautan pintas. Panah dan Enter memilih urutan. Escape mengembalikan fokus dari galeri dan keranjang.
- R-33 PASS. Perbaikan UI sesi ini ditulis langsung dalam TSX dan CSS.
- R-34 PASS. Tema terang tunggal mengikuti panduan desain. Panel gelap untuk foto utama dan perjalanan pesanan.
- R-35 PASS. Build produksi dan Playwright lulus. Pemeriksaan tambahan pada tujuh thumbnail, panel informasi, kontrol jumlah dan footer tidak mencatat kesalahan konsol.
- R-36 PASS. Tidak ada klaim kepatuhan, pelanggan atau pengiriman fisik.
- R-37 PASS. [Arah visual](../../../DESIGN.md) menetapkan ENERGY 2, RHYTHM 2 dan MOTION 2.
- R-38 PASS. Checkout menjelaskan pembayaran simulasi tanpa pengiriman. Riwayat menggunakan snapshot pesanan.

## Tujuan visual

- R-01 PASS. Arang solid memisahkan foto utama dan riwayat proses dari permukaan terang.
- R-04 PASS. Ikon keyboard, mouse dan headphone membedakan aktivitas di filter.
- R-06 PASS. Inter lokal menjaga keterbacaan, dengan angka sejajar pada harga dan total.
- R-07 PASS. Tidak ada pola latar dekoratif.
- R-08 PASS. Panah maju hanya menunjukkan perpindahan ke checkout. Panah kembali mengikuti tautan navigasi.
- R-09 PASS. Status pesanan menampilkan teks dan ikon berdasarkan data server.
- R-10 PASS. Header dan panel tidak memakai efek kaca.
- R-12 PASS. Bayangan menandai menu terbuka, kartu saat ditunjuk, dan jarak keyboard dari latar.
- R-13 PASS. Garis fokus dan tepi tipis menggantikan cahaya menyebar.
- R-14 PASS. Keyboard utama menempati bidang lebar, enam produk lain memiliki skala setara untuk dibandingkan.
- R-19 PASS. Animasi langkah berlangsung sekali. Sesuai permintaan, animasi perjalanan dan kartu tetap aktif jika sistem mengurangi gerakan.
- R-22 PASS. Gambar menampilkan barang yang sama dengan SKU.

## Hierarki dan konsistensi

- ENERGY PASS. Foto keyboard dan harga menjadi pusat perhatian katalog.
- RHYTHM PASS. Galeri, daftar belanja dan dua kolom struk mengikuti tugas masing-masing.
- MOTION PASS. Transisi 180 ms menunjukkan interaksi. Tidak ada gerakan berulang tanpa akhir.
- Fokus PASS. Foto memimpin pilihan, total memimpin checkout, status memimpin struk.
- Ruang PASS. Pencarian sejajar judul, filter dan urutan berada dalam satu kelompok.
- Aksen PASS. Biru menandai tindakan dan interaksi, warna status disertai keterangan.
- Identitas PASS. Judul rapat dan angka rupiah sejajar diulang dari katalog hingga struk.
- Arah PASS. Panduan desain mencatat audiens, jenis toko, dan alasan visual.
- C-1 PASS. Pemilihan warna, tipografi dan gerak tercatat di DESIGN.md.
- C-2 PASS. Tes memverifikasi alur sampai pesanan selesai, respons hilang dan percobaan ulang.
- C-3 PASS. Ringkasan menunjukkan biaya tiap produk dan satu total.
- C-4 PASS. Tes memeriksa layar kecil, keyboard, jaringan putus dan isolasi sesi.
- C-5 PASS. Langkah transaksi berasal dari riwayat layanan.
- R-05 PASS. Halaman produk memakai foto besar, keranjang memakai daftar dan riwayat menampilkan transaksi.
- R-11 PASS. Sudut kecil untuk kontrol, panel 16 px dan kapsul untuk tindakan utama.
- R-15 PASS. Tombol menyebut tindakan seperti Tambah, Buat pesanan dan Beli lagi.
- R-16 PASS. Deskripsi produk berisi informasi perangkat tanpa slogan promosi.
- R-20 PASS. Riwayat mendukung pencarian berdasarkan nomor dan pemilihan status.
- R-21 PASS. Latar terang mempertahankan kontras barang dan teks.
- R-29 PASS. Palet utama putih, abu, arang dan satu aksen biru.
- R-30 PASS. Merek kelinci, kategori aktivitas dan riwayat per layanan mengikuti konteks RabbitLab.
- R-31 PASS. Panduan desain menjelaskan tujuan foto, aksen, jarak dan gerak.
