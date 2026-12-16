# Kas RW 08

## Fitur Upload Nota
- Admin dapat melampirkan foto nota (JPG/JPEG/PNG/WebP, maks. 4 MB) saat tambah/edit transaksi; nota disimpan di Google Drive folder `KAS RW 08 - SINDUREJAN / 01 - BUKTI NOTA`, referensinya di kolom `nota_*` tabel `transactions`.
- Endpoint: `/api/drive/nota` (GET lihat, POST upload/ganti, DELETE hapus) — semua wajib token admin Supabase.
- **Jalankan dulu** `supabase/migrations/20261212_add_nota_columns.sql` di Supabase SQL Editor sebelum memakai kode baru.
- Tes: `npm test` (tanpa credential; Drive & Supabase disimulasikan).
- Jalankan lokal: isi `.env.local` (lihat `.env.example` + kredensial Google), lalu `npm install && npm start`.


## Laporan Keuangan PDF (1 bulan + 1 tahun + 1 kategori = 1 file)

**Endpoint:** `POST /api/drive/report` (khusus admin, token Supabase di header `Authorization`)
Body JSON: `{ "month": 12, "year": 2026, "category_id": "<uuid kategori>" }`

**Aturan:**
- Satu PDF per kombinasi bulan + tahun + kategori. Tidak ada PDF gabungan / "Semua Kategori".
- Nama file: `Laporan_[NamaKategori]_[Bulan]_[Tahun].pdf`, mis. `Laporan_Kas_Air_Desember_2026.pdf`.
- Disimpan di Google Drive: `KAS RW 08 - SINDUREJAN / 02 - ARSIP LAPORAN PDF`.
- Kombinasi belum punya PDF -> dibuat baru. Sudah ada -> **konten file yang sama diperbarui lewat File ID** (`drive.files.update`), tidak dihapus-lalu-dibuat-ulang, tidak ada duplikat.
- File dikenali lewat properti Drive `reportKey` (`<category_id>_<tahun>-<bulan>`), jadi mengganti nama kategori tidak membuat duplikat (nama file ikut diperbarui). PDF lama tanpa properti ini diadopsi lewat nama file yang sama.
- Notifikasi sukses hanya tampil setelah upload/update selesai dan diverifikasi (File ID, tipe, dan ukuran file di Drive cocok dengan PDF yang dikirim). Jika gagal, admin melihat pesan error dan PDF tidak diklaim berhasil.
- Total dihitung dari SELURUH transaksi sesuai filter (dibaca berhalaman 1000 baris di server), bukan dari data yang tampil di tabel admin.

**Cara membuat PDF pertama:**
1. Login admin -> bagian **Laporan Keuangan PDF**.
2. Pilih Bulan, Tahun, Kategori (daftar kategori diambil dari Supabase).
3. Klik **Generate / Update PDF**. Hasil: "PDF baru berhasil dibuat" + tautan ke Google Drive.

**Cara memperbarui PDF yang sudah ada:** pilih kombinasi yang sama lalu klik tombol yang sama. Hasil: "PDF berhasil diperbarui" (File ID tetap sama).

**Jika transaksi berubah (pembaruan manual, tidak otomatis):**
- Transaksi diedit nominal/keterangan atau dihapus -> generate ulang PDF bulan + tahun + kategori transaksi itu.
- Transaksi **pindah kategori** -> generate ulang DUA PDF: kategori lama dan kategori baru (bulan/tahun sama).
- Transaksi **pindah tanggal ke bulan lain** -> generate ulang DUA PDF: bulan lama dan bulan baru (kategori sama).
- Pindah kategori sekaligus bulan -> generate ulang DUA PDF: (kategori lama, bulan lama) dan (kategori baru, bulan baru).

**Catatan:** jika dua admin menekan tombol untuk kombinasi yang sama pada saat bersamaan, server menolak yang kedua (HTTP 409) selama server yang sama masih memproses. Jika terdeteksi file ganda di Drive, respons memuat peringatan; file tertua yang diperbarui dan duplikat dihapus manual.

**Tes:** `node test/report.test.js` (Supabase dan Drive disimulasikan; PDF contoh ditulis ke `test/output/`).


## Menu Admin & Halaman Publik (UI/UX)
- Admin (`/admin.html`): sidebar berisi Dashboard, Kategori, Transaksi & Nota, Laporan PDF, **Google Drive & QR Code**, **Dokumentasi Website**. Alamat menu memakai hash (`#drive`, `#docs`, dst.).
- Dokumentasi Website dimuat dari `GET /api/drive/check?view=docs` (wajib token admin; digabung di `check.js` agar tidak menambah fungsi serverless). Isinya ada di `lib/docs/websiteDocs.js`; ubah file itu bila implementasi berubah.
- Halaman warga `/drive.html` menampilkan folder Google Drive (embed). URL folder disimpan di `public/drive-config.js`; QR Code admin dibuat dari URL yang sama, secara lokal (`public/vendor/qrcode.js`, MIT). Agar warga bisa membuka: General Access folder = *Anyone with the link - Viewer*.
- Standar tampilan (tombol, tabel, modal, sidebar) ada di `public/theme.css`. Tabel memakai `table.kas-table` + `data-label` pada `td`; di layar <=640px baris menjadi kartu.
