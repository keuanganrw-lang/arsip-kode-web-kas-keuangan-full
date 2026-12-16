// Isi menu admin "Dokumentasi Website". Dikirim hanya lewat GET /api/drive/check?view=docs
// (wajib token admin), sehingga tidak ikut terunduh oleh pengunjung publik.
// Isinya mengikuti source code; JANGAN menaruh nilai password/API key/token/secret di sini (hanya nama variabel).

const sections = [
{ id: 'gambaran', title: '1. Gambaran umum sistem', body: `
<p>Kas RW 08 Sindurejan adalah portal transparansi keuangan warga. Warga dapat melihat saldo, transaksi, dan arsip Google Drive tanpa login. Admin login untuk mengelola kategori, transaksi, nota, dan laporan PDF.</p>
<ul>
<li><b>Halaman publik:</b> <code>index.html</code> (ringkasan &amp; transaksi) dan <code>drive.html</code> (arsip Google Drive).</li>
<li><b>Halaman admin:</b> <code>admin.html</code> (login + dashboard dengan sidebar).</li>
<li><b>Backend:</b> fungsi serverless Node.js di folder <code>api/</code>, hanya untuk Google Drive (nota, laporan PDF, cek koneksi) dan konfigurasi Supabase.</li>
<li><b>Data:</b> Supabase (PostgreSQL + Auth). Berkas nota dan PDF disimpan di Google Drive.</li>
</ul>` },
{ id: 'teknologi', title: '2. Teknologi yang digunakan', body: `
<table class="doc-table"><thead><tr><th>Bagian</th><th>Teknologi</th></tr></thead><tbody>
<tr><td data-label="Bagian">Frontend</td><td data-label="Teknologi">HTML, JavaScript (ES module), Tailwind CSS via CDN, <code>theme.css</code> (tema &amp; komponen bersama), Font Awesome, font Newsreader &amp; Public Sans. Tanpa framework build (tidak ada React/Vue).</td></tr>
<tr><td data-label="Bagian">Database &amp; Auth</td><td data-label="Teknologi">Supabase (<code>@supabase/supabase-js</code>), dengan Row Level Security.</td></tr>
<tr><td data-label="Bagian">Backend</td><td data-label="Teknologi">Node.js, fungsi serverless Vercel (CommonJS) di <code>api/</code>.</td></tr>
<tr><td data-label="Bagian">Google Drive</td><td data-label="Teknologi">Paket <code>googleapis</code>, OAuth 2.0 dengan refresh token, scope <code>drive.file</code>.</td></tr>
<tr><td data-label="Bagian">Laporan PDF</td><td data-label="Teknologi">Paket <code>pdfkit</code> (dibuat di server).</td></tr>
<tr><td data-label="Bagian">QR Code</td><td data-label="Teknologi">Encoder QR lokal <code>public/vendor/qrcode.js</code> (lisensi MIT), digambar ke canvas di browser. Tanpa layanan luar.</td></tr>
<tr><td data-label="Bagian">Hosting</td><td data-label="Teknologi">Vercel (<code>vercel.json</code>: <code>outputDirectory: public</code>, tanpa framework).</td></tr>
</tbody></table>` },
{ id: 'struktur', title: '3. Struktur dan fungsi direktori', body: `
<table class="doc-table"><thead><tr><th>Lokasi</th><th>Fungsi</th></tr></thead><tbody>
<tr><td data-label="Lokasi"><code>public/</code></td><td data-label="Fungsi">Seluruh halaman yang disajikan ke browser: <code>index.html</code>, <code>drive.html</code>, <code>admin.html</code>, <code>theme.css</code>, <code>supabaseClient.js</code>, <code>drive-config.js</code>, <code>vendor/qrcode.js</code>.</td></tr>
<tr><td data-label="Lokasi"><code>api/config.js</code></td><td data-label="Fungsi">Mengirim URL dan anon key Supabase ke browser (nilai dari environment variable).</td></tr>
<tr><td data-label="Lokasi"><code>api/drive/</code></td><td data-label="Fungsi"><code>nota.js</code> (nota), <code>report.js</code> (laporan PDF), <code>check.js</code> (cek koneksi Drive dan dokumentasi ini), <code>auth.js</code> &amp; <code>callback.js</code> (OAuth Google), <code>index.js</code> (pengarah rute).</td></tr>
<tr><td data-label="Lokasi"><code>lib/drive/</code></td><td data-label="Fungsi">Logika bersama: <code>googleDriveService.js</code>, <code>authMiddleware.js</code> (cek admin), <code>notaValidation.js</code>, <code>reportPdf.js</code>, <code>upload.js</code>, <code>backup.js</code>.</td></tr>
<tr><td data-label="Lokasi"><code>supabase/</code></td><td data-label="Fungsi"><code>schema.sql</code> (tabel, RLS, trigger) dan <code>migrations/</code> (kolom nota).</td></tr>
<tr><td data-label="Lokasi"><code>scripts/</code></td><td data-label="Fungsi"><code>bootstrapToken.js</code>: bantuan mengambil refresh token Google.</td></tr>
<tr><td data-label="Lokasi"><code>test/</code></td><td data-label="Fungsi">Tes otomatis (<code>npm test</code>), Supabase dan Drive disimulasikan.</td></tr>
<tr><td data-label="Lokasi"><code>server.js</code></td><td data-label="Fungsi">Server lokal untuk pengembangan (<code>npm start</code>, port 3000).</td></tr>
</tbody></table>` },
{ id: 'alur', title: '4. Alur kerja frontend dan backend', body: `
<ol>
<li>Browser memuat halaman, lalu <code>supabaseClient.js</code> mengambil URL &amp; anon key dari <code>/api/config</code> dan membuat client Supabase.</li>
<li><b>Data transaksi dan kategori</b> dibaca/ditulis langsung dari browser ke Supabase. Keamanan dijaga oleh RLS: semua orang boleh membaca, hanya admin yang boleh menambah/ubah/hapus.</li>
<li><b>Hal yang menyangkut Google Drive</b> (nota, PDF, cek koneksi) lewat <code>/api/drive/...</code>. Browser mengirim token login admin di header <code>Authorization</code>; server memeriksa token dan role admin sebelum bertindak.</li>
<li>Kredensial Google hanya ada di server (environment variable), tidak pernah dikirim ke browser.</li>
</ol>` },
{ id: 'database', title: '5. Database dan tabel utama', body: `
<table class="doc-table"><thead><tr><th>Tabel</th><th>Isi</th></tr></thead><tbody>
<tr><td data-label="Tabel"><code>profiles</code></td><td data-label="Isi">Satu baris per pengguna (<code>id</code>, <code>email</code>, <code>role</code> = <code>admin</code> atau <code>viewer</code>).</td></tr>
<tr><td data-label="Tabel"><code>categories</code></td><td data-label="Isi">Kategori kas (<code>name</code> unik). UI admin juga memakai kolom <code>is_active</code> untuk mengarsipkan kategori; kolom ini tidak tercantum di <code>schema.sql</code> di repository, jadi pastikan sudah ada di database Anda.</td></tr>
<tr><td data-label="Tabel"><code>transactions</code></td><td data-label="Isi"><code>category_id</code>, <code>amount</code>, <code>type</code> (<code>income</code>/<code>expense</code>), <code>description</code>, <code>transaction_date</code>, dan kolom <code>nota_*</code> (ID file Drive, nama, tipe, ukuran).</td></tr>
<tr><td data-label="Tabel"><code>audit_logs</code></td><td data-label="Isi">Tersedia di skema untuk catatan audit; belum dipakai oleh kode aplikasi saat ini.</td></tr>
</tbody></table>
<p>Kategori yang sudah dipakai transaksi tidak bisa dihapus (<code>on delete restrict</code>); gunakan Arsipkan. Saldo dihitung di browser dari pemasukan dikurangi pengeluaran; tidak ada kolom saldo.</p>` },
{ id: 'drive', title: '6. Integrasi Google Drive', body: `
<ul>
<li><b>Folder aplikasi (otomatis):</b> <code>KAS RW 08 - SINDUREJAN</code> berisi <code>01 - BUKTI NOTA</code> dan <code>02 - ARSIP LAPORAN PDF</code>. Dibuat otomatis jika belum ada (tombol Periksa Koneksi di Dashboard).</li>
<li><b>Akses:</b> OAuth 2.0 dengan satu akun pemilik Drive. Server memakai refresh token dari environment variable. Scope <code>drive.file</code> hanya mengakses file yang dibuat aplikasi.</li>
<li><b>Arsip untuk warga:</b> halaman <code>drive.html</code> menampilkan folder Drive lewat embed Google dan tombol buka. URL folder ada di <code>public/drive-config.js</code>. Tidak ada data Drive yang disalin ke database.</li>
<li><b>Izin folder:</b> agar warga bisa melihat, pemilik folder harus mengatur General Access menjadi <i>Anyone with the link - Viewer</i>. Aplikasi tidak menembus autentikasi Google.</li>
<li>Menu <b>Google Drive &amp; QR Code</b> membuat QR dari URL folder tersebut.</li>
</ul>` },
{ id: 'auth', title: '7. Sistem autentikasi admin', body: `
<ul>
<li>Login memakai email dan password Supabase Auth (<code>signInWithPassword</code>).</li>
<li>Setelah login, aplikasi membaca <code>profiles.role</code>. Jika bukan <code>admin</code>, sesi dikeluarkan dan dashboard tidak ditampilkan.</li>
<li>Endpoint <code>/api/drive/*</code> memeriksa token dan role admin lewat <code>authMiddleware.js</code> (401 jika token tidak valid, 403 jika bukan admin).</li>
<li>Akun baru otomatis berperan <code>viewer</code> (trigger database). Peran admin diberikan lewat Supabase (SQL Editor), karena pengguna biasa tidak boleh mengubah role sendiri.</li>
</ul>` },
{ id: 'kelola', title: '8. Mengelola kategori dan transaksi', body: `
<ol>
<li>Buka menu <b>Kategori</b>: Tambah Kategori, ubah nama, Arsipkan/Aktifkan, atau Hapus (hanya jika belum dipakai transaksi).</li>
<li>Buka menu <b>Transaksi</b> lalu Tambah Transaksi: pilih jenis, kategori aktif, nominal, tanggal (tidak boleh melewati hari ini), dan keterangan.</li>
<li>Edit lewat ikon pensil; hapus lewat ikon tempat sampah (ada konfirmasi). Kategori arsip tetap tampil pada transaksi lama.</li>
<li>Perubahan langsung tampil di halaman publik. PDF laporan tidak otomatis ikut berubah; buat ulang bila perlu.</li>
</ol>` },
{ id: 'nota', title: '9. Mengunggah nota', body: `
<ol>
<li>Pada form Tambah atau Edit Transaksi, pilih <b>Foto Nota</b> (JPG, JPEG, PNG, WebP; maksimal 4 MB).</li>
<li>Saat disimpan, file dikirim ke <code>/api/drive/nota</code>, diperiksa server (tipe, ukuran, isi file), lalu disimpan di Drive folder <code>01 - BUKTI NOTA</code>. Referensinya disimpan di kolom <code>nota_*</code>.</li>
<li>Ikon struk pada baris transaksi membuka nota (hanya admin). Nota dapat diganti atau dihapus lewat Edit Transaksi.</li>
<li>Pastikan migrasi <code>supabase/migrations/20261212_add_nota_columns.sql</code> sudah dijalankan.</li>
</ol>` },
{ id: 'pdf', title: '10. Membuat dan mengunduh laporan PDF', body: `
<ol>
<li>Buka menu <b>Laporan PDF</b>, pilih Bulan, Tahun, dan Kategori, lalu klik <b>Generate / Update PDF</b>.</li>
<li>Satu PDF untuk satu kombinasi bulan + tahun + kategori, bernama <code>Laporan_[Kategori]_[Bulan]_[Tahun].pdf</code>, disimpan di <code>02 - ARSIP LAPORAN PDF</code>.</li>
<li>Jika sudah ada, file yang sama diperbarui (bukan dibuat ganda). Setelah selesai muncul tautan <b>Buka di Drive</b> untuk melihat atau mengunduh.</li>
<li>Jika transaksi diubah, buat ulang PDF terkait secara manual (pindah kategori atau bulan: dua PDF).</li>
</ol>` },
{ id: 'backup', title: '11. Backup dan restore', body: `
<p>Aplikasi ini <b>belum memiliki fitur backup/restore otomatis</b> di dalam menu admin. Yang tersedia saat ini:</p>
<ul>
<li><b>Laporan PDF</b> di Google Drive sebagai arsip hasil bulanan.</li>
<li><b>Data database</b> berada di Supabase. Cadangan dan pemulihan dilakukan lewat dashboard Supabase (ekspor tabel atau fitur backup sesuai paket Anda), bukan lewat aplikasi ini.</li>
<li><b>Struktur database</b> dapat dibuat ulang dari <code>supabase/schema.sql</code> dan folder <code>migrations/</code>. Data transaksi harus dipulihkan dari ekspor terpisah.</li>
<li>Kode sumber ada di repository Git.</li>
</ul>
<p>Disarankan mengekspor tabel <code>transactions</code> dan <code>categories</code> secara berkala dan menyimpannya di Drive.</p>` },
{ id: 'deploy', title: '12. Deployment dan konfigurasi environment', body: `
<ol>
<li>Deploy ke Vercel dari repository; file statis diambil dari <code>public/</code>, fungsi dari <code>api/</code>. Batas Vercel Hobby: maksimal 12 fungsi serverless (saat ini 7 file di <code>api/</code>).</li>
<li>Jalankan <code>supabase/schema.sql</code> lalu migrasi nota di Supabase SQL Editor.</li>
<li>Isi environment variable di Vercel (hanya <b>nama</b> yang ditulis di sini, nilainya rahasia):
<table class="doc-table"><thead><tr><th>Variabel</th><th>Kegunaan</th></tr></thead><tbody>
<tr><td data-label="Variabel"><code>SUPABASE_URL</code>, <code>SUPABASE_ANON_KEY</code></td><td data-label="Kegunaan">Koneksi Supabase</td></tr>
<tr><td data-label="Variabel"><code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code>, <code>GOOGLE_REDIRECT_URI</code></td><td data-label="Kegunaan">OAuth Google</td></tr>
<tr><td data-label="Variabel"><code>GOOGLE_REFRESH_TOKEN</code></td><td data-label="Kegunaan">Akses Drive oleh server</td></tr>
<tr><td data-label="Variabel"><code>OAUTH_STATE_SECRET</code></td><td data-label="Kegunaan">Penandatangan state OAuth (min. 32 karakter di production)</td></tr>
</tbody></table></li>
<li>Refresh token diambil sekali lewat <code>/api/drive/auth</code> (lihat <code>docs/drive/README.md</code>), lalu disimpan manual di Vercel.</li>
<li>Lokal: isi <code>.env.local</code> (tidak masuk Git), lalu <code>npm install</code> dan <code>npm start</code>. Tes: <code>npm test</code>.</li>
<li><b>Jangan</b> pernah menaruh nilai rahasia di kode, halaman, atau repository.</li>
</ol>` }
];

function renderDocsHtml() {
    const toc = sections.map(s => `<li><a href="#doc-${s.id}" data-doc-link="doc-${s.id}">${s.title}</a></li>`).join('');
    const body = sections.map(s => `<section class="doc-section" id="doc-${s.id}"><h3>${s.title}</h3>${s.body}</section>`).join('');
    return `<nav class="doc-toc" aria-label="Daftar isi"><p class="doc-toc-title">Daftar isi</p><ol>${toc}</ol></nav><div class="doc-body">${body}</div>`;
}

module.exports = { renderDocsHtml, sections };
