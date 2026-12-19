---
version: alpha
name: RabbitLab
description: Toko periferal meja kerja dengan katalog foto dan perjalanan pesanan.
colors:
  canvas: "#ffffff"
  surface: "#f4f6f8"
  ink: "#101319"
  secondary: "#5b626e"
  line: "#dee2e7"
  accent: "#164aec"
typography:
  body: Inter
  heading: Bricolage Grotesque
  display: Big Shoulders
---

# RabbitLab · Mejamu, ritmemu.

Pengunjung bisa mengenali perangkat di meja, membandingkan harga dan stok dari katalog, lalu melacak pesanan setelah checkout. Foto, nama produk, dan harga mendapat ruang utama. Gunakan bahasa Indonesia yang ringkas untuk tindakan dan pesan pemulihan.

## Referensi Awwwards

Pratinjau situs di Awwwards memberi acuan untuk hierarki judul, kontrol galeri, dan komposisi foto.

- [Chande Bootcamp](https://www.awwwards.com/sites/chande-bootcamp-2026) memakai huruf kapital padat dan susunan gambar asimetris. Gunakan Big Shoulders untuk judul dua baris dan selingi kartu biasa dengan kartu lebar.
- [Ross Halfin Photography](https://www.awwwards.com/sites/ross-halfin-photography) menempatkan navigasi urutan foto di bawah gambar. RabbitLab menyediakan empat pratinjau yang bisa dipilih langsung.
- [Kaat DM](https://www.awwwards.com/sites/kaat-dm) menyatukan judul dan foto dalam satu komposisi. Pertahankan ruang kosong di sekitar judul saat foto berubah ukuran.

- [Insta360 X6](https://www.awwwards.com/sites/insta360-x6) menempatkan perangkat di kanan sehingga judul dan tombol di kiri mudah dibaca. Pada ponsel, susun teks di atas perangkat.
- [HITIQ](https://www.awwwards.com/sites/hitiq) menampilkan perangkat dalam skala besar bersama judul singkat. Di RabbitLab, tiga penanda di meja membuka produk terkait.
- [Almada Label](https://www.awwwards.com/sites/almada-label) memberi ruang luas untuk fotografi. Gunakan satu bidang foto per produk. Seperti pada kartu Almada, munculkan kontrol tambahan di atas foto saat penunjuk masuk.
- [OKAPA](https://www.awwwards.com/sites/okapa) memakai transisi tombol 500 ms dalam sampel hover yang diperiksa melalui Awwwards MCP. Di RabbitLab, label Lihat cepat naik selama 500 ms saat foto membesar mengikuti posisi kursor.

## Karusel

Buka dengan “Mejamu, ritmemu.” dan tiga penanda perangkat. Tiga poster berikutnya memperlihatkan Wood68, Model O3, dan Meze 99. Setiap poster produk membuka galeri saat fotonya dipilih. Tombol di bawah judul menampilkan kategori yang sesuai. Poster berganti otomatis setiap enam detik selama karusel terpasang. Slide keluar dan masuk bergeser bersama secara horizontal selama 750 ms. Thumbnail, panah, keyboard dan usapan tetap tersedia untuk navigasi manual. Setiap pilihan manual memulai hitungan enam detik baru.

## Katalog

Header putih memuat logo kelinci biru, Produk, Pesanan, pencarian, Favorit, dan keranjang. Pencarian pindah ke baris kedua pada layar kecil. Gunakan seluruh lebar layar untuk ilustrasi pembuka. Pertahankan posisi tombol plus terhadap keyboard, mouse dan headphone saat mengubah potongan gambar. Gambar meja merupakan ilustrasi AI berdasarkan tiga foto berlisensi. Kartu dan galeri memakai [foto produk asli](apps/store/public/assets/README.txt).

Tampilkan 50 produk dalam dua hingga empat kolom sesuai ruang. Muat delapan gambar pertama segera dan tunda gambar berikutnya sampai mendekati layar. Gunakan satu baris thumbnail yang dapat digulir dalam galeri. Setiap kartu memuat favorit, foto, jenis perangkat, nama, harga rupiah, stok dan tombol tambah. Setelah produk ditambahkan, tampilkan jumlah di kiri atas foto agar harga dan stok tetap sejajar. Tombol minus mengurangi jumlah hingga nol. Klik jumlah untuk memeriksa keranjang, foto untuk melihat galeri, dan nama untuk membuka halaman produk. Filter Keyboard, Mouse (termasuk trackpad), serta Audio dapat digabungkan dengan pencarian dan urutan harga. Saat hasil kosong, sediakan jalan kembali ke seluruh katalog. Tampilkan tombol coba lagi jika permintaan gagal.

## Belanja dan pesanan

Galeri mendukung panah keyboard dan Escape. Halaman produk memiliki URL sendiri. Keranjang samping memudahkan perubahan jumlah selama belanja. Halaman keranjang dan checkout menampilkan rincian biaya sebelum konfirmasi. Riwayat pesanan menyediakan pencarian, filter status dan akses ke detail. Tampilkan status, waktu dan rincian langkah di perjalanan pesanan. Pertahankan akses ke cetak struk dan beli lagi.

## Interaksi

Gunakan Inter lokal untuk seluruh label, harga, nomor pesanan dan waktu. Biru menandai fokus, pilihan dan respons saat penunjuk berada di atas kontrol. Saat penunjuk berada di atas tombol atau opsi, gunakan latar #164aec dan teks putih. Kolom nomor pesanan memakai satu garis fokus biru setebal 2 px. Kartu naik 2 px dan foto membesar 9% selama 550 ms. Penunjuk menggeser foto maksimal 3,5% dari pusat. Tombol dan tautan berubah warna dalam 180 ms. Gunakan [combobox](apps/store/src/Dropdown.tsx) kustom untuk urutan dan status. Pastikan fokus keyboard terlihat dan kembali ke pemicu setelah dialog ditutup.

Katalog utama dan kategori mengulang 50 SKU atau bagian yang sesuai dengan filter. [CatalogFeed](apps/store/src/CatalogFeed.tsx) menambah konten ke bawah tanpa mengatur ulang posisi gulir. Ruang untuk bagian di luar layar dipertahankan sesuai tinggi kartu. Judul Katalog tidak memuat angka. Pencarian dan favorit memiliki batas. Tombol kembali ke atas muncul setelah melewati satu tinggi layar.

Lenis memperhalus roda mouse. Tombol Jelajahi produk mengarahkan pengunjung ke katalog dengan percepatan dan perlambatan selama 1,05 detik. Sentuhan memakai gulir bawaan. Lenis dilepas selama dialog terbuka agar gulir di dalam dialog tetap berfungsi. Animasi karusel, galeri, panel keranjang, dropdown, langkah pesanan dan gulir halus tetap berjalan saat pengaturan pengurangan gerakan perangkat aktif. Karusel tidak memiliki kontrol jeda. Keputusan ini mengurangi kendali pengunjung yang sensitif terhadap gerakan.

Lihat [aturan CSS](apps/store/src/styles.css) dan [bukti pengujian lokal](evidence/local/README.md#mejamu-ritmemu).
