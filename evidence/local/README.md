# Bukti verifikasi lokal

Run dilaksanakan 19 Desember 2026 WIB di workspace ini. Semua data sintetis. Checkout, PostgreSQL, broker dan simulator yang dijalankan bersifat lokal. Tidak ada commit SHA karena metadata Git tidak tersedia di workspace.

## Screenshot browser

| Viewport | Katalog | Detail |
|---|---|---|
| 320 × 800 | [Katalog 320](browser/catalog-320.png) | |
| 390 × 844 | [Katalog 390](browser/catalog-390.png) | [Detail 390](browser/order-390.png) |
| 768 × 1024 | [Katalog 768](browser/catalog-768.png) | |
| 1440 × 900 | [Katalog 1440](browser/catalog-1440.png) | [Detail 1440](browser/order-1440.png) |

Gambar direkam dengan Chromium headless dari browser Playwright, aset lokal dan backend RabbitLab yang sedang berjalan. Angka nol pada Loop Studio berasal dari skenario perebutan stok sebelumnya. Playwright menguji fokus tombol Escape, overflow, isolasi sesi, waktu server, salin UUID, checkout timeout dengan key yang sama, reload, offline, decline dan notifikasi tertunda.

## Reproduksi

~~~bash
task verify render-platform
RABBITLAB_TRACE=1 RABBITLAB_CHAOS=1 RABBITLAB_BROWSER=1 RABBITLAB_BENCHMARK=1 task test
task test-retry
task test-alert
task test-connectivity
~~~

Simpan output dan screenshot privat melalui RABBITLAB_EVIDENCE dan RABBITLAB_BROWSER_EVIDENCE. Jangan salin file credential, cookie headers, Vault output init atau state Terraform. Lihat [status dan keterbatasan](../../docs/implementation-status.md).

[Output tersanitasi](results.txt) mencatat hasil integrasi, timing retry, benchmark consumer, evaluator alert, dan perhitungan kapasitas. Benchmark melaporkan waktu ACK API dan throughput pada satu broker lokal. Hasil pengukuran bukan dasar sizing LKE tanpa uji lanjutan.

## Katalog foto asli

Versi [DESIGN.md terbaru](../../DESIGN.md) diterapkan pada katalog Apple Magic Keyboard, Logitech MX Master 3S, dan Audio-Technica ATH-M50. Build, tes integrasi lokal, serta Playwright pada empat viewport lulus.

[Katalog desktop](apple-catalog/catalog-1440.png) · [Katalog tablet](apple-catalog/catalog-768.png) · [Katalog ponsel](apple-catalog/catalog-390.png) · [Katalog 320 px](apple-catalog/catalog-320.png) · [Detail desktop](apple-catalog/order-1440.png) · [Detail ponsel](apple-catalog/order-390.png).

## Katalog dengan filter aktivitas

Uji lokal menggunakan `python3 scripts/local.py test` untuk integrasi dan `python3 scripts/local.py serve` untuk pengujian browser terpisah. Jalankan `LAB_URL=http://127.0.0.1:54173 RABBITLAB_BROWSER_EVIDENCE=evidence/local/awwwards node tests/browser.mjs` dengan `OPERATOR_TOKEN` yang sama di kedua proses untuk menyertakan skenario operator. Gunakan `CHROMIUM_EXECUTABLE` jika lokasi Chromium berbeda dari bawaan Playwright.

[Katalog desktop](awwwards/catalog-1440.png) · [Tablet](awwwards/catalog-768.png) · [Ponsel](awwwards/catalog-390.png) · [Layar 320 px](awwwards/catalog-320.png) · [Detail desktop](awwwards/order-1440.png) · [Detail ponsel](awwwards/order-390.png).
