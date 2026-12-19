# Kontrak RabbitLab

- [OpenAPI](openapi.json) mendefinisikan sesi, katalog, checkout, daftar, proyeksi timeline dan inbox.
- [AsyncAPI](asyncapi.json) dan [JSON Schema](schemas/event.json) mendefinisikan CloudEvents 1.0 JSON. [topology.json](topology.json) merupakan input renderer broker.
- [Fixture](fixtures/) mencakup event valid, penambahan field opsional dan nilai total invalid. Ketiga bahasa memuat file yang sama. Event di atas 65.536 byte atau type tidak dikenal ditolak pada consumer. Poison dialihkan dengan NACK tanpa requeue.

Publish bisnis merutekan type versi sebagai routing key. AMQP properties message_id, correlation_id, type dan content_type mewakili id, subject, type dan JSON structured mode. Header causationid, traceparent dan tracestate opsional. Header attempt milik subscription transport, cycle membedakan percobaan redrive baru dari attempt lama. Posisi event terminal di antrean tidak menjamin prasyarat sebelumnya telah diterima. Lihat [transisi](../docs/architecture.md).

Penambahan field opsional harus tetap dapat diparsing pembaca lama. Pertahankan JSON Schema pembaca yang mengizinkan field ekstra. Ubah type dan binding ke v2 jika perubahan wajib atau arti field lama berubah. Uji dahulu dengan fixture v1, fixture baru, dual-binding terarah, dan rollback cutover.
