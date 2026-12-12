// Jalankan: node test/report.test.js  (tanpa credential asli; Supabase & Drive disimulasikan di memori)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { PassThrough } = require('stream');
const R = require('../lib/drive/reportPdf');
const { createReportHandler, upsertReportPdfWith, monthRange } = require('../api/drive/report');

let pass = 0, fail = 0;
async function t(name, fn) {
    try { await fn(); console.log('[PASS]', name); pass++; }
    catch (e) { console.error('[FAIL]', name, '-', e.message); fail++; }
}

const CAT_AIR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CAT_RW = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OUT_DIR = path.join(__dirname, 'output');
fs.mkdirSync(OUT_DIR, { recursive: true });

// ---------- data transaksi tiruan ----------
let seq = 0;
const tx = (cat, date, type, amount, description) => ({ id: `t${++seq}`, category_id: cat, transaction_date: date, type, amount, description, created_at: `2026-01-01T00:00:${String(seq % 60).padStart(2, '0')}Z` });
const LONG = 'Pembelian pipa PVC, sambungan, lem, dan ongkos tukang untuk perbaikan jaringan air bersih RT 03 yang bocor dekat gerbang utama kampung. '.repeat(4);
function makeTxs() {
    const rows = [
        tx(CAT_AIR, '2026-12-01', 'income', '1500000.00', 'Iuran air warga Desember'),
        tx(CAT_AIR, '2026-12-05', 'expense', '350000.50', LONG),
        tx(CAT_AIR, '2026-12-31', 'expense', '100000.00', 'Token listrik pompa'),
        tx(CAT_AIR, '2026-11-30', 'income', '900000.00', 'Iuran air November'),
        tx(CAT_AIR, '2027-01-01', 'income', '777.00', 'Bukan Desember'),
        tx(CAT_RW, '2026-12-02', 'income', '2000000.00', 'Kas RW Desember'),
        tx(CAT_RW, '2026-11-10', 'expense', '250000.00', 'Konsumsi rapat November'),
    ];
    for (let i = 0; i < 2300; i++) rows.push(tx(CAT_RW, '2026-10-15', i % 3 ? 'expense' : 'income', '1000.00', 'Transaksi massal ' + i));
    return rows;
}

// ---------- Supabase tiruan (mendukung eq/gte/lt/order/range, kategori, paginasi) ----------
function fakeSupabase(rows, opts = {}) {
    const cats = { [CAT_AIR]: { id: CAT_AIR, name: 'Kas Air' }, [CAT_RW]: { id: CAT_RW, name: 'Kas RW' } };
    const stats = { txQueries: 0 };
    return { stats, from(table) {
        const f = []; let rng = null; const ord = [];
        const q = {
            select() { return q; },
            eq(c, v) { f.push(r => r[c] === v); q._eq = [c, v]; return q; },
            gte(c, v) { f.push(r => r[c] >= v); return q; },
            lt(c, v) { f.push(r => r[c] < v); return q; },
            order(c, o) { ord.push([c, o.ascending]); return q; },
            range(a, b) { rng = [a, b]; return q; },
            maybeSingle() { return Promise.resolve({ data: cats[q._eq[1]] || null, error: null }); },
            then(res, rej) {
                if (opts.dbFails) return Promise.resolve({ data: null, error: { message: 'x' } }).then(res, rej);
                stats.txQueries++;
                let d = rows.filter(r => f.every(fn => fn(r)));
                d.sort((x, y) => { for (const [c, asc] of ord) { if (x[c] !== y[c]) return (x[c] < y[c] ? -1 : 1) * (asc ? 1 : -1); } return 0; });
                if (rng) d = d.slice(rng[0], rng[1] + 1);
                return Promise.resolve({ data: d, error: null }).then(res, rej);
            }
        };
        return q;
    } };
}

// ---------- Google Drive tiruan (menyimpan konten per File ID) ----------
function fakeDrive(opts = {}) {
    const files = {}; let n = 0; const calls = [];
    const readAll = async (s) => { const c = []; for await (const x of s) c.push(x); return Buffer.concat(c); };
    const matches = (f, q) => {
        if (f.trashed) return false;
        const k = /value='([^']+)'/.exec(q); const nm = /name = '((?:[^'\\]|\\.)*)'/.exec(q);
        if (k) return f.appProperties.reportKey === k[1];
        if (nm) return f.name === nm[1].replace(/\\'/g, "'");
        return true;
    };
    return { files, calls, files_api: {
        list: async ({ q }) => { calls.push('list'); return { data: { files: Object.values(files).filter(f => matches(f, q)).map(f => ({ id: f.id, name: f.name, createdTime: f.createdTime })) } }; },
        create: async ({ requestBody, media }) => {
            calls.push('create'); if (opts.createFails) throw new Error('quota');
            const id = 'FILEID' + String(++n).padStart(6, '0'); const content = await readAll(media.body);
            files[id] = { id, name: requestBody.name, appProperties: requestBody.appProperties, content, mimeType: 'application/pdf', createdTime: String(n).padStart(8, '0') };
            return { data: { id, name: requestBody.name, webViewLink: 'https://drive.google.com/file/d/' + id } };
        },
        update: async ({ fileId, requestBody, media }) => {
            calls.push('update:' + fileId); if (opts.updateFails) throw new Error('boom');
            const f = files[fileId]; if (!f) throw new Error('404');
            f.content = await readAll(media.body); if (requestBody && requestBody.name) f.name = requestBody.name;
            if (requestBody && requestBody.appProperties) f.appProperties = requestBody.appProperties;
            return { data: { id: fileId, name: f.name } };
        },
        get: async ({ fileId }) => { calls.push('get'); const f = files[fileId]; return { data: { id: f.id, name: f.name, size: String(opts.wrongSize ? f.content.length + 1 : f.content.length), mimeType: f.mimeType, trashed: false, webViewLink: 'https://drive.google.com/file/d/' + f.id } }; },
        delete: async () => { throw new Error('TIDAK BOLEH delete'); }
    } };
}
const asDriveClient = (d) => ({ files: d.files_api });

function mkHandler(rows, drv, sbOpts) {
    const sb = fakeSupabase(rows, sbOpts);
    const real = require('../lib/drive/authMiddleware');
    let admin = true;
    const h = createReportHandler({
        requireAdmin: async (req, res, next) => { if (!admin) { res.statusCode = 401; res.setHeader('Content-Type', 'application/json'); return res.end('{"error":"Unauthorized"}'); } return next(); },
        getSupabaseClient: () => sb,
        drive: { upsertReportPdf: (p) => upsertReportPdfWith(asDriveClient(drv), 'FOLDER_PDF', p) },
        now: () => new Date('2026-12-13T07:05:00Z')
    });
    return { h, sb, setAdmin: (v) => { admin = v; } };
}
async function call(h, body, method = 'POST') {
    const req = new PassThrough(); req.method = method; req.headers = { authorization: 'Bearer x', host: 'localhost' }; req.url = '/api/drive/report';
    req.end(typeof body === 'string' ? body : JSON.stringify(body));
    const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
    await h(req, res); return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
}
const pdfText = (buf) => buf.toString('latin1');

(async () => {
    await t('format Rupiah & sen (tanpa error floating point)', () => {
        assert.strictEqual(R.formatRupiahFromCents(0), 'Rp0');
        assert.strictEqual(R.formatRupiahFromCents(150000000), 'Rp1.500.000');
        assert.strictEqual(R.formatRupiahFromCents(35000050), 'Rp350.000,50');
        assert.strictEqual(R.formatRupiahFromCents(-100000), '-Rp1.000');
        assert.strictEqual(R.summarize([{ type: 'income', amount: '0.10' }, { type: 'income', amount: '0.20' }]).incomeCents, 30);
    });
    await t('nama file konsisten Laporan_[Kategori]_[Bulan]_[Tahun].pdf', () => {
        assert.strictEqual(R.buildReportFileName('Kas Air', 12, 2026), 'Laporan_Kas_Air_Desember_2026.pdf');
        assert.strictEqual(R.buildReportFileName('Kas RW', 12, 2026), 'Laporan_Kas_RW_Desember_2026.pdf');
        assert.strictEqual(R.buildReportFileName('Duit Sampah', 12, 2026), 'Laporan_Duit_Sampah_Desember_2026.pdf');
        assert.strictEqual(R.buildReportFileName('Kas Air', 11, 2026), 'Laporan_Kas_Air_November_2026.pdf');
    });
    await t('jam cetak dalam WIB (UTC+7)', () => {
        assert.ok(R.formatPrintedAtWib(new Date('2026-12-13T07:05:00Z')).includes('14.05 WIB'));
    });
    await t('rentang bulan (Desember -> Januari tahun berikut)', () => {
        assert.deepStrictEqual(monthRange(12, 2026), { start: '2026-12-01', end: '2027-01-01' });
        assert.deepStrictEqual(monthRange(2, 2026), { start: '2026-02-01', end: '2026-03-01' });
    });

    const rows = makeTxs(); const drv = fakeDrive(); const { h, sb } = mkHandler(rows, drv);
    let airDes;
    await t('KAS AIR Desember 2026: buat file baru, hanya transaksi bulan+kategori itu', async () => {
        const r = await call(h, { month: 12, year: 2026, category_id: CAT_AIR });
        assert.strictEqual(r.status, 200, JSON.stringify(r.json));
        assert.strictEqual(r.json.action, 'created');
        assert.strictEqual(r.json.file_name, 'Laporan_Kas_Air_Desember_2026.pdf');
        assert.strictEqual(r.json.transaction_count, 3);
        assert.strictEqual(r.json.totals.income_cents, 150000000);
        assert.strictEqual(r.json.totals.expense_cents, 35000050 + 10000000);
        assert.strictEqual(r.json.totals.balance_cents, 150000000 - 45000050);
        airDes = r.json;
        fs.writeFileSync(path.join(OUT_DIR, r.json.file_name), drv.files[r.json.file_id].content);
    });
    await t('KAS RW Desember 2026 (kategori lain, periode sama) -> file terpisah', async () => {
        const r = await call(h, { month: 12, year: 2026, category_id: CAT_RW });
        assert.strictEqual(r.json.action, 'created'); assert.notStrictEqual(r.json.file_id, airDes.file_id);
        assert.strictEqual(r.json.transaction_count, 1);
        fs.writeFileSync(path.join(OUT_DIR, r.json.file_name), drv.files[r.json.file_id].content);
    });
    await t('KAS AIR November 2026 (periode lain, kategori sama) -> file terpisah', async () => {
        const r = await call(h, { month: 11, year: 2026, category_id: CAT_AIR });
        assert.strictEqual(r.json.action, 'created'); assert.strictEqual(r.json.file_name, 'Laporan_Kas_Air_November_2026.pdf');
        assert.strictEqual(r.json.totals.income_cents, 90000000);
        fs.writeFileSync(path.join(OUT_DIR, r.json.file_name), drv.files[r.json.file_id].content);
    });
    await t('KAS RW November 2026 -> total pengeluaran saja', async () => {
        const r = await call(h, { month: 11, year: 2026, category_id: CAT_RW });
        assert.strictEqual(r.json.totals.balance_cents, -25000000);
        fs.writeFileSync(path.join(OUT_DIR, r.json.file_name), drv.files[r.json.file_id].content);
    });
    await t('empat kombinasi = empat file berbeda di Drive', () => {
        assert.strictEqual(Object.keys(drv.files).length, 4);
    });

    await t('UPDATE: kombinasi sama memakai File ID yang sama, tanpa file baru/hapus', async () => {
        rows.push(tx(CAT_AIR, '2026-12-20', 'income', '50000.00', 'Transaksi baru setelah PDF pertama'));
        const before = drv.files[airDes.file_id].content;
        const r = await call(h, { month: 12, year: 2026, category_id: CAT_AIR });
        assert.strictEqual(r.json.action, 'updated');
        assert.strictEqual(r.json.file_id, airDes.file_id);
        assert.strictEqual(Object.keys(drv.files).length, 4);
        assert.ok(drv.calls.includes('update:' + airDes.file_id));
        assert.strictEqual(r.json.transaction_count, 4);
        assert.strictEqual(r.json.totals.income_cents, 155000000);
        assert.ok(!before.equals(drv.files[airDes.file_id].content));
    });
    await t('transaksi pindah kategori: PDF lama & baru bisa dibuat ulang masing-masing', async () => {
        const moved = rows.find(r => r.description === 'Iuran air warga Desember'); moved.category_id = CAT_RW;
        const a = await call(h, { month: 12, year: 2026, category_id: CAT_AIR });
        const b = await call(h, { month: 12, year: 2026, category_id: CAT_RW });
        assert.strictEqual(a.json.action, 'updated'); assert.strictEqual(b.json.action, 'updated');
        assert.strictEqual(a.json.transaction_count, 3); assert.strictEqual(b.json.transaction_count, 2);
        assert.strictEqual(Object.keys(drv.files).length, 4);
    });
    await t('ganti nama kategori tidak membuat duplikat (cari lewat appProperties) & nama file ikut diperbarui', async () => {
        const d2 = fakeDrive(); const m = mkHandler(makeTxs(), d2);
        const first = await call(m.h, { month: 12, year: 2026, category_id: CAT_AIR });
        const f = d2.files[first.json.file_id]; f.name = 'nama_lama.pdf';
        const again = await call(m.h, { month: 12, year: 2026, category_id: CAT_AIR });
        assert.strictEqual(again.json.file_id, first.json.file_id); assert.strictEqual(Object.keys(d2.files).length, 1);
        assert.strictEqual(d2.files[first.json.file_id].name, 'Laporan_Kas_Air_Desember_2026.pdf');
    });
    await t('PDF lama tanpa appProperties diadopsi lewat nama file (tidak duplikat)', async () => {
        const d2 = fakeDrive(); d2.files.OLD1234567 = { id: 'OLD1234567', name: 'Laporan_Kas_Air_Desember_2026.pdf', appProperties: {}, content: Buffer.from('x'), mimeType: 'application/pdf', createdTime: '0' };
        const m = mkHandler(makeTxs(), d2);
        const r = await call(m.h, { month: 12, year: 2026, category_id: CAT_AIR });
        assert.strictEqual(r.json.action, 'updated'); assert.strictEqual(r.json.file_id, 'OLD1234567'); assert.strictEqual(Object.keys(d2.files).length, 1);
    });
    await t('seluruh transaksi ikut dihitung walau > 1000 baris (paginasi server)', async () => {
        const d2 = fakeDrive(); const m = mkHandler(makeTxs(), d2);
        const r = await call(m.h, { month: 10, year: 2026, category_id: CAT_RW });
        assert.strictEqual(r.json.transaction_count, 2300);
        assert.strictEqual(r.json.totals.income_cents, 767 * 100000); // i%3==0 -> 767 pemasukan x Rp1.000
        assert.strictEqual(r.json.totals.expense_cents, 1533 * 100000);
        assert.ok(m.sb.stats.txQueries >= 3);
        assert.ok(r.json.pages > 1);
        fs.writeFileSync(path.join(OUT_DIR, 'multi_halaman_Kas_RW_Oktober_2026.pdf'), d2.files[r.json.file_id].content);
    });
    await t('tanpa transaksi: PDF tetap dibuat, rekap Rp0', async () => {
        const d2 = fakeDrive(); const m = mkHandler(makeTxs(), d2);
        const r = await call(m.h, { month: 3, year: 2026, category_id: CAT_AIR });
        assert.strictEqual(r.status, 200); assert.strictEqual(r.json.transaction_count, 0);
        assert.deepStrictEqual(r.json.totals, { income_cents: 0, expense_cents: 0, balance_cents: 0 });
        const buf = d2.files[r.json.file_id].content; assert.strictEqual(buf.slice(0, 5).toString(), '%PDF-');
        fs.writeFileSync(path.join(OUT_DIR, r.json.file_name), buf);
    });
    await t('PDF: A4 landscape (841.89 x 595.28)', async () => {
        const buf = fs.readFileSync(path.join(OUT_DIR, 'Laporan_Kas_Air_Desember_2026.pdf'));
        assert.ok(/MediaBox \[0 0 841\.89\d* 595\.28/.test(pdfText(buf)), 'MediaBox bukan A4 landscape');
    });
    await t('Drive gagal (create) -> error 502, tidak mengklaim sukses', async () => {
        const m = mkHandler(makeTxs(), fakeDrive({ createFails: true }));
        const r = await call(m.h, { month: 12, year: 2026, category_id: CAT_AIR });
        assert.strictEqual(r.status, 502); assert.notStrictEqual(r.json.status, 'success'); assert.ok(/belum dibuat\/diperbarui/.test(r.json.error));
    });
    await t('Drive gagal (update) -> error 502', async () => {
        const d2 = fakeDrive(); const m = mkHandler(makeTxs(), d2);
        await call(m.h, { month: 12, year: 2026, category_id: CAT_AIR }); d2.files_api.update = async () => { throw new Error('boom'); };
        const r = await call(m.h, { month: 12, year: 2026, category_id: CAT_AIR });
        assert.strictEqual(r.status, 502); assert.notStrictEqual(r.json.status, 'success');
    });
    await t('verifikasi ukuran gagal -> error 502', async () => {
        const m = mkHandler(makeTxs(), fakeDrive({ wrongSize: true }));
        const r = await call(m.h, { month: 12, year: 2026, category_id: CAT_AIR });
        assert.strictEqual(r.status, 502);
    });
    await t('DB gagal -> error 500, Drive tidak disentuh', async () => {
        const d2 = fakeDrive(); const m = mkHandler(makeTxs(), d2, { dbFails: true });
        const r = await call(m.h, { month: 12, year: 2026, category_id: CAT_AIR });
        assert.strictEqual(r.status, 500); assert.strictEqual(d2.calls.length, 0);
    });
    await t('validasi: kategori kosong/"semua", bulan, tahun, JSON rusak, method, non-admin', async () => {
        const m = mkHandler(makeTxs(), fakeDrive());
        assert.strictEqual((await call(m.h, { month: 12, year: 2026, category_id: 'semua' })).status, 400);
        assert.strictEqual((await call(m.h, { month: 12, year: 2026 })).status, 400);
        assert.strictEqual((await call(m.h, { month: 13, year: 2026, category_id: CAT_AIR })).status, 400);
        assert.strictEqual((await call(m.h, { month: 12, year: 1800, category_id: CAT_AIR })).status, 400);
        assert.strictEqual((await call(m.h, '{bukan json')).status, 400);
        assert.strictEqual((await call(m.h, {}, 'GET')).status, 405);
        assert.strictEqual((await call(m.h, { month: 12, year: 2026, category_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' })).status, 404);
        m.setAdmin(false); assert.strictEqual((await call(m.h, { month: 12, year: 2026, category_id: CAT_AIR })).status, 401);
    });
    await t('tidak ada pemanggilan files.delete (tidak hapus & buat ulang)', () => {
        assert.ok(!drv.calls.some(c => c.startsWith('delete')));
    });

    console.log(`\n${pass} lulus, ${fail} gagal`);
    process.exit(fail ? 1 : 0);
})();
