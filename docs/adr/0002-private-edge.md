# ADR 0002 · Edge privat

NGF mengakhiri HTTPS untuk `lab.jai-dev.work` (sertifikat Let's Encrypt DNS-01 via webhook Porkbun), lalu meneruskan /api ke Kong DB-less dan / ke SPA. Akses default hanya dengan tunnel loopback. HTTPRoute dan Gateway berada satu namespace, jadi ReferenceGrant tidak diperlukan. Kong mengelola ukuran request, request ID dan rate limit lokal. Hak baca pesanan tetap diperiksa Order dari cookie sesi. [Overlay publik](../../platform/public) sengaja terpisah. [Bab aplikasi](../runbooks/05-aplikasi.md) mencatat cara membuktikan kedua jalur.
