// Jalankan: node test/nota.test.js  (tanpa credential asli; Drive & Supabase disimulasikan di memori)
const assert = require('assert');
const { Readable, PassThrough } = require('stream');
const { validateNotaFile, MAX_NOTA_BYTES } = require('../api/drive/notaValidation');
const { createNotaHandler } = require('../api/drive/nota');
const realAuth = require('../api/drive/authMiddleware');

let pass = 0, fail = 0;
async function t(name, fn) {
    try { await fn(); console.log('[PASS]', name); pass++; }
    catch (e) { console.error('[FAIL]', name, '-', e.message); fail++; }
}

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50, 2)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(30, 3)]);
const TX = '11111111-1111-4111-8111-111111111111';
const TX2 = '22222222-2222-4222-8222-222222222222';

function codeOf(fn) { try { fn(); return null; } catch (e) { return e.code; } }

// ---------- simulasi Supabase & Drive ----------
function makeWorld(opts = {}) {
    const rows = { [TX]: { id: TX, nota_drive_file_id: null, nota_file_name: null, nota_mime_type: null }, [TX2]: { id: TX2, nota_drive_file_id: 'oldFileId12345', nota_file_name: 'lama.jpg', nota_mime_type: 'image/jpeg' } };
    const driveFiles = { oldFileId12345: Buffer.from('OLD') };
    const log = { driveDeletes: [], driveUploads: [] };
    let n = 0;
    const drive = {
        uploadNota: async (buf, name, mime) => {
            if (opts.uploadFails) throw new Error('drive down');
            const id = 'newFileId' + (++n) + '0000';
            driveFiles[id] = buf; log.driveUploads.push(id);
            return { fileId: id, webViewLink: 'https://drive.example/' + id, fileName: name };
        },
        deleteNota: async (id) => {
            log.driveDeletes.push(id);
            if (opts.deleteFails) throw new Error('delete failed');
            delete driveFiles[id];
        },
        downloadNota: async (id) => { if (!driveFiles[id]) { const e = new Error('nf'); e.code = 404; throw e; } return Readable.from(driveFiles[id]); },
        isInNotaFolder: async (id) => !!driveFiles[id],
        isNotFound: (e) => e && e.code === 404
    };
    const sb = {
        from: () => {
            const st = { filters: [], upd: null, col: null };
            const q = {
                select(c) { st.sel = c; return q; },
                update(o) { st.upd = o; return q; },
                eq(c, v) { st.filters.push([c, v]); return q; },
                is(c, v) { st.filters.push([c, v]); return q; },
                limit() { return q; },
                _match() { return Object.values(rows).filter(r => st.filters.every(([c, v]) => r[c] === v)); },
                maybeSingle() { const m = q._match(); return Promise.resolve({ data: m[0] || null, error: null }); },
                then(res, rej) {
                    let out;
                    if (st.upd) {
                        if (opts.dbUpdateFails) out = { data: null, error: { message: 'db fail' } };
                        else { const m = q._match(); m.forEach(r => Object.assign(r, st.upd)); out = { data: m.map(r => ({ id: r.id })), error: null }; }
                    } else out = { data: q._match(), error: null };
                    return Promise.resolve(out).then(res, rej);
                }
            };
            return q;
        }
    };
    const handler = createNotaHandler({
        requireAdmin: opts.realAuth ? realAuth.requireAdmin : async (req, res, next) => next(),
        getSupabaseClient: () => sb,
        drive
    });
    return { rows, driveFiles, log, handler };
}

function call(handler, { method = 'POST', query = '', body = null, headers = {} } = {}) {
    return new Promise((resolve) => {
        const req = body ? Readable.from([body]) : Readable.from([]);
        req.method = method; req.url = '/api/drive/nota' + query;
        req.headers = { host: 'localhost', authorization: 'Bearer faketoken', ...headers };
        if (body) req.headers['content-length'] = String(body.length);
        const chunks = [];
        const res = new PassThrough();
        res.headers = {};
        res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
        res.end = ((orig) => (d) => { if (d) chunks.push(Buffer.from(d)); orig.call(res); resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }); })(res.end.bind(res));
        res.on('data', (d) => chunks.push(d));
        res.headersSent = false;
        handler(req, res);
    });
}
const j = (r) => JSON.parse(r.body.toString());
const upHeaders = (mime, name) => ({ 'x-nota-mime': mime, 'x-nota-filename': encodeURIComponent(name) });

(async () => {
    // ---- validasi file ----
    await t('JPG valid diterima', () => assert.strictEqual(validateNotaFile(JPEG, 'image/jpeg', 'a.jpg').mime, 'image/jpeg'));
    await t('JPEG valid diterima', () => assert.strictEqual(validateNotaFile(JPEG, 'image/jpeg', 'a.JPEG').ext, 'jpeg'));
    await t('PNG valid diterima', () => assert.strictEqual(validateNotaFile(PNG, 'image/png', 'a.png').mime, 'image/png'));
    await t('WebP valid diterima', () => assert.strictEqual(validateNotaFile(WEBP, 'image/webp', 'a.webp').mime, 'image/webp'));
    await t('MIME tidak didukung (gif/pdf) ditolak', () => { assert.strictEqual(codeOf(() => validateNotaFile(JPEG, 'image/gif', 'a.gif')), 'BAD_MIME'); assert.strictEqual(codeOf(() => validateNotaFile(JPEG, 'application/pdf', 'a.pdf')), 'BAD_MIME'); });
    await t('Ekstensi tidak cocok MIME ditolak', () => assert.strictEqual(codeOf(() => validateNotaFile(JPEG, 'image/jpeg', 'a.png')), 'BAD_EXTENSION'));
    await t('Tanpa ekstensi ditolak', () => assert.strictEqual(codeOf(() => validateNotaFile(JPEG, 'image/jpeg', 'nota')), 'BAD_EXTENSION'));
    await t('Magic bytes palsu (teks bernama .jpg) ditolak', () => assert.strictEqual(codeOf(() => validateNotaFile(Buffer.from('<?php echo 1; ?>'), 'image/jpeg', 'a.jpg')), 'BAD_SIGNATURE'));
    await t('MIME PNG tetapi isi JPEG ditolak', () => assert.strictEqual(codeOf(() => validateNotaFile(JPEG, 'image/png', 'a.png')), 'BAD_SIGNATURE'));
    await t('RIFF tanpa WEBP ditolak', () => assert.strictEqual(codeOf(() => validateNotaFile(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(8)]), 'image/webp', 'a.webp')), 'BAD_SIGNATURE'));
    await t('File kosong ditolak', () => assert.strictEqual(codeOf(() => validateNotaFile(Buffer.alloc(0), 'image/jpeg', 'a.jpg')), 'EMPTY_FILE'));
    await t('File > 4 MB ditolak', () => assert.strictEqual(codeOf(() => validateNotaFile(Buffer.concat([JPEG, Buffer.alloc(MAX_NOTA_BYTES)]), 'image/jpeg', 'a.jpg')), 'FILE_TOO_LARGE'));
    await t('File tepat 4 MB diterima', () => assert.ok(validateNotaFile(Buffer.concat([JPEG, Buffer.alloc(MAX_NOTA_BYTES - JPEG.length)]), 'image/jpeg', 'a.jpg')));
    await t('Nama file path traversal disanitasi', () => assert.strictEqual(validateNotaFile(JPEG, 'image/jpeg', '../../etc/pa ss.jpg').safeName, 'pa_ss.jpg'));

    // ---- autentikasi (middleware asli, tanpa jaringan) ----
    await t('Auth: POST tanpa token -> 401, Drive/DB tidak disentuh', async () => {
        const w = makeWorld({ realAuth: true });
        const r = await call(w.handler, { query: '?transaction_id=' + TX, body: JPEG, headers: { ...upHeaders('image/jpeg', 'a.jpg'), authorization: undefined } });
        assert.strictEqual(r.status, 401); assert.strictEqual(w.log.driveUploads.length, 0);
    });
    await t('Auth: DELETE tanpa token -> 401', async () => {
        const w = makeWorld({ realAuth: true });
        const r = await call(w.handler, { method: 'DELETE', query: '?transaction_id=' + TX2, headers: { authorization: undefined } });
        assert.strictEqual(r.status, 401); assert.strictEqual(w.log.driveDeletes.length, 0); assert.ok(w.rows[TX2].nota_drive_file_id);
    });
    await t('Auth: GET tanpa token -> 401', async () => {
        const w = makeWorld({ realAuth: true });
        const r = await call(w.handler, { method: 'GET', query: '?transaction_id=' + TX2, headers: { authorization: undefined } });
        assert.strictEqual(r.status, 401);
    });
    await t('Auth: header bukan Bearer -> 401', async () => {
        const w = makeWorld({ realAuth: true });
        const r = await call(w.handler, { method: 'GET', query: '?transaction_id=' + TX2, headers: { authorization: 'Basic abc' } });
        assert.strictEqual(r.status, 401);
    });

    // ---- alur fungsional ----
    await t('Tambah transaksi + nota: file ke Drive, referensi tersimpan di DB', async () => {
        const w = makeWorld();
        const r = await call(w.handler, { query: '?transaction_id=' + TX, body: JPEG, headers: upHeaders('image/jpeg', 'nota toko.jpg') });
        assert.strictEqual(r.status, 200, r.body.toString());
        assert.ok(w.rows[TX].nota_drive_file_id.startsWith('newFileId'));
        assert.strictEqual(w.rows[TX].nota_mime_type, 'image/jpeg'); assert.strictEqual(w.rows[TX].nota_file_name, 'nota_toko.jpg'); assert.strictEqual(w.rows[TX].nota_size_bytes, JPEG.length);
        assert.ok(w.driveFiles[w.rows[TX].nota_drive_file_id]);
    });
    await t('Upload ditolak backend: file palsu / MIME salah / terlalu besar', async () => {
        const w = makeWorld();
        let r = await call(w.handler, { query: '?transaction_id=' + TX, body: Buffer.from('bukan gambar'), headers: upHeaders('image/jpeg', 'a.jpg') });
        assert.strictEqual(r.status, 415);
        r = await call(w.handler, { query: '?transaction_id=' + TX, body: JPEG, headers: upHeaders('image/gif', 'a.gif') });
        assert.strictEqual(r.status, 415);
        r = await call(w.handler, { query: '?transaction_id=' + TX, body: Buffer.concat([JPEG, Buffer.alloc(MAX_NOTA_BYTES)]), headers: upHeaders('image/jpeg', 'a.jpg') });
        assert.strictEqual(r.status, 413);
        assert.strictEqual(w.log.driveUploads.length, 0); assert.strictEqual(w.rows[TX].nota_drive_file_id, null);
    });
    await t('transaction_id tidak valid -> 400', async () => {
        const w = makeWorld();
        const r = await call(w.handler, { query: '?transaction_id=abc', body: JPEG, headers: upHeaders('image/jpeg', 'a.jpg') });
        assert.strictEqual(r.status, 400);
    });
    await t('Transaksi tidak ada -> 404, tidak ada upload', async () => {
        const w = makeWorld();
        const r = await call(w.handler, { query: '?transaction_id=33333333-3333-4333-8333-333333333333', body: JPEG, headers: upHeaders('image/jpeg', 'a.jpg') });
        assert.strictEqual(r.status, 404); assert.strictEqual(w.log.driveUploads.length, 0);
    });
    await t('Edit tanpa mengganti nota: tidak ada request nota -> nota lama utuh', async () => {
        const w = makeWorld(); // frontend tidak memanggil endpoint nota bila tidak ada perubahan
        assert.strictEqual(w.rows[TX2].nota_drive_file_id, 'oldFileId12345'); assert.strictEqual(w.log.driveUploads.length, 0); assert.strictEqual(w.log.driveDeletes.length, 0);
    });
    await t('Ganti nota: referensi baru, file lama dihapus dari Drive', async () => {
        const w = makeWorld();
        const r = await call(w.handler, { query: '?transaction_id=' + TX2, body: PNG, headers: upHeaders('image/png', 'baru.png') });
        assert.strictEqual(r.status, 200);
        assert.notStrictEqual(w.rows[TX2].nota_drive_file_id, 'oldFileId12345'); assert.strictEqual(w.rows[TX2].nota_mime_type, 'image/png');
        assert.deepStrictEqual(w.log.driveDeletes, ['oldFileId12345']); assert.ok(!w.driveFiles.oldFileId12345);
    });
    await t('Hapus nota: referensi DB dikosongkan dan file Drive dihapus', async () => {
        const w = makeWorld();
        const r = await call(w.handler, { method: 'DELETE', query: '?transaction_id=' + TX2 });
        assert.strictEqual(r.status, 200); assert.strictEqual(j(r).deleted, true);
        assert.strictEqual(w.rows[TX2].nota_drive_file_id, null); assert.strictEqual(w.rows[TX2].nota_file_name, null); assert.ok(!w.driveFiles.oldFileId12345);
    });
    await t('Hapus nota pada transaksi tanpa nota: idempotent', async () => {
        const w = makeWorld(); const r = await call(w.handler, { method: 'DELETE', query: '?transaction_id=' + TX });
        assert.strictEqual(r.status, 200); assert.strictEqual(j(r).deleted, false);
    });
    await t('Lihat nota: gambar di-stream dengan header aman', async () => {
        const w = makeWorld(); const r = await call(w.handler, { method: 'GET', query: '?transaction_id=' + TX2 });
        assert.strictEqual(r.status, 200); assert.strictEqual(r.headers['content-type'], 'image/jpeg'); assert.strictEqual(r.headers['x-content-type-options'], 'nosniff'); assert.strictEqual(r.body.toString(), 'OLD');
    });
    await t('Lihat nota tanpa nota -> 404; file hilang di Drive -> 404', async () => {
        const w = makeWorld(); let r = await call(w.handler, { method: 'GET', query: '?transaction_id=' + TX });
        assert.strictEqual(r.status, 404);
        delete w.driveFiles.oldFileId12345; r = await call(w.handler, { method: 'GET', query: '?transaction_id=' + TX2 });
        assert.strictEqual(r.status, 404); assert.strictEqual(j(r).code, 'DRIVE_FILE_MISSING');
    });

    // ---- kegagalan ----
    await t('Gagal upload Drive: 502, DB & nota lama tidak berubah', async () => {
        const w = makeWorld({ uploadFails: true });
        const r = await call(w.handler, { query: '?transaction_id=' + TX2, body: PNG, headers: upHeaders('image/png', 'baru.png') });
        assert.strictEqual(r.status, 502); assert.strictEqual(w.rows[TX2].nota_drive_file_id, 'oldFileId12345'); assert.strictEqual(w.log.driveDeletes.length, 0);
        assert.ok(!r.body.toString().includes('drive down'));
    });
    await t('Gagal simpan DB: file baru di Drive di-rollback, nota lama utuh', async () => {
        const w = makeWorld({ dbUpdateFails: true });
        const r = await call(w.handler, { query: '?transaction_id=' + TX2, body: PNG, headers: upHeaders('image/png', 'baru.png') });
        assert.strictEqual(r.status, 500); assert.strictEqual(j(r).code, 'DB_SAVE_FAILED');
        assert.strictEqual(w.rows[TX2].nota_drive_file_id, 'oldFileId12345'); assert.ok(w.driveFiles.oldFileId12345);
        assert.strictEqual(w.log.driveUploads.length, 1); assert.deepStrictEqual(w.log.driveDeletes, w.log.driveUploads);
        assert.ok(!j(r).orphan);
    });
    await t('Gagal DB + rollback Drive gagal: dilaporkan sebagai file yatim', async () => {
        const w = makeWorld({ dbUpdateFails: true, deleteFails: true });
        const origErr = console.error; console.error = () => {};
        const r = await call(w.handler, { query: '?transaction_id=' + TX, body: JPEG, headers: upHeaders('image/jpeg', 'a.jpg') });
        console.error = origErr;
        assert.strictEqual(r.status, 500); assert.strictEqual(j(r).orphan, true); assert.strictEqual(j(r).orphan_file_id, w.log.driveUploads[0]);
    });
    await t('Ganti nota berhasil tapi hapus file lama gagal: sukses dengan peringatan yatim', async () => {
        const w = makeWorld({ deleteFails: true });
        const origErr = console.error; console.error = () => {};
        const r = await call(w.handler, { query: '?transaction_id=' + TX2, body: PNG, headers: upHeaders('image/png', 'baru.png') });
        console.error = origErr;
        assert.strictEqual(r.status, 200); assert.strictEqual(j(r).orphan_file_id, 'oldFileId12345'); assert.ok(j(r).warning);
    });
    await t('Hapus nota: gagal DB -> file Drive TIDAK dihapus', async () => {
        const w = makeWorld({ dbUpdateFails: true });
        const r = await call(w.handler, { method: 'DELETE', query: '?transaction_id=' + TX2 });
        assert.strictEqual(r.status, 500); assert.ok(w.driveFiles.oldFileId12345); assert.strictEqual(w.rows[TX2].nota_drive_file_id, 'oldFileId12345');
    });
    await t('Hapus nota: Drive gagal -> referensi dihapus, dilaporkan yatim', async () => {
        const w = makeWorld({ deleteFails: true });
        const origErr = console.error; console.error = () => {};
        const r = await call(w.handler, { method: 'DELETE', query: '?transaction_id=' + TX2 });
        console.error = origErr;
        assert.strictEqual(r.status, 200); assert.strictEqual(w.rows[TX2].nota_drive_file_id, null); assert.strictEqual(j(r).orphan_file_id, 'oldFileId12345');
    });

    // ---- pembersihan yatim ----
    await t('DELETE ?file_id= menolak file yang masih dirujuk transaksi (409)', async () => {
        const w = makeWorld(); const r = await call(w.handler, { method: 'DELETE', query: '?file_id=oldFileId12345' });
        assert.strictEqual(r.status, 409); assert.ok(w.driveFiles.oldFileId12345);
    });
    await t('DELETE ?file_id= menghapus file yatim di folder nota', async () => {
        const w = makeWorld(); w.driveFiles.yatimFile123456 = Buffer.from('x');
        const r = await call(w.handler, { method: 'DELETE', query: '?file_id=yatimFile123456' });
        assert.strictEqual(r.status, 200); assert.ok(!w.driveFiles.yatimFile123456);
    });
    await t('DELETE ?file_id= file di luar folder nota -> 404, id tidak valid -> 400', async () => {
        const w = makeWorld(); let r = await call(w.handler, { method: 'DELETE', query: '?file_id=bukanDiFolder123' });
        assert.strictEqual(r.status, 404); r = await call(w.handler, { method: 'DELETE', query: '?file_id=' + encodeURIComponent('../x') });
        assert.strictEqual(r.status, 400);
    });
    await t('Method tidak diizinkan -> 405', async () => {
        const w = makeWorld(); const r = await call(w.handler, { method: 'PUT', query: '?transaction_id=' + TX });
        assert.strictEqual(r.status, 405);
    });

    console.log(`\nHasil: ${pass} lulus, ${fail} gagal.`);
    process.exit(fail ? 1 : 0);
})();
