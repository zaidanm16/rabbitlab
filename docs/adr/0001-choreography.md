# ADR 0001 · Choreography dan bukti pemrosesan

Order menerima HTTP 202 setelah transaksi awal. Setiap pemilik data menulis outbox dalam transaksi yang sama dengan efek lokal dan memproyeksikan fakta yang dapat datang tidak berurutan. Pilihan ini memperlihatkan fan-out, competing consumer, dan dampak binding hilang secara langsung. Alternatif orchestrator pusat membuat alur perintah lebih mudah dilacak namun mengikat keputusan lanjutan pada satu komponen. Bukti waktu, causation dan perbandingan saldo ada di [saga](../architecture.md) dan [tes](../../tests/integration.py).
