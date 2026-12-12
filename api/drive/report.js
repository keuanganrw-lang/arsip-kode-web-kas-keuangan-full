// Endpoint laporan PDF (khusus admin):
//   POST /api/drive/report   body JSON: { "month": 12, "year": 2026, "category_id": "<uuid>" }
// Aturan: 1 bulan + 1 tahun + 1 kategori = 1 file PDF di folder '02 - ARSIP LAPORAN PDF'.
// Jika PDF kombinasi tsb sudah ada -> konten file yang SAMA diperbarui lewat File ID (drive.files.update).
// Jika belum ada -> dibuat baru. Operasi DB memakai token admin (RLS tetap berlaku); tanpa service-role key.

const { Readable } = require('stream');
const { renderReportPdf, buildReportFileName, MONTH_NAMES } = require('../../lib/drive/reportPdf');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAIN_FOLDER_NAME = 'KAS RW 08 - SINDUREJAN';
const PDF_FOLDER_NAME = '02 - ARSIP LAPORAN PDF';
const PAGE_SIZE = 1000;
const MAX_ROWS = 100000;
const MAX_BODY_BYTES = 4096;

class ReportError extends Error {
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

function sendJson(res, status, body) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
}

async function readJsonBody(req) {
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
    let raw;
    if (Buffer.isBuffer(req.body)) raw = req.body;
    else if (typeof req.body === 'string') raw = Buffer.from(req.body);
    else {
        const chunks = [];
        let total = 0;
        for await (const chunk of req) {
            total += chunk.length;
            if (total > MAX_BODY_BYTES) throw new ReportError(413, 'BODY_TOO_LARGE', 'Permintaan terlalu besar.');
            chunks.push(chunk);
        }
        raw = Buffer.concat(chunks);
    }
    if (raw.length > MAX_BODY_BYTES) throw new ReportError(413, 'BODY_TOO_LARGE', 'Permintaan terlalu besar.');
    try { return JSON.parse(raw.toString('utf8') || '{}'); } catch (_) {
        throw new ReportError(400, 'BAD_JSON', 'Body permintaan harus berupa JSON.');
    }
}

function validateParams(body) {
    const month = Number(body.month);
    const year = Number(body.year);
    const categoryId = typeof body.category_id === 'string' ? body.category_id : '';
    if (!Number.isInteger(month) || month < 1 || month > 12) {
        throw new ReportError(400, 'BAD_MONTH', 'Bulan tidak valid.');
    }
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        throw new ReportError(400, 'BAD_YEAR', 'Tahun tidak valid.');
    }
    if (!UUID_RE.test(categoryId)) {
        throw new ReportError(400, 'BAD_CATEGORY', 'Kategori wajib dipilih (satu kategori per PDF).');
    }
    return { month, year, categoryId };
}

function monthRange(month, year) {
    const pad = (n) => String(n).padStart(2, '0');
    const start = `${year}-${pad(month)}-01`;
    const end = month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`;
    return { start, end };
}

// ---------- Google Drive: buat baru / update berdasarkan File ID ----------

/**
 * @param {object} drive  klien googleapis drive v3 (atau tiruan saat tes)
 * @param {string} folderId  ID folder '02 - ARSIP LAPORAN PDF'
 * @param {{reportKey:string, fileName:string, buffer:Buffer}} p
 */
async function upsertReportPdfWith(drive, folderId, { reportKey, fileName, buffer }) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new Error('Buffer PDF kosong.');
    const media = () => ({ mimeType: 'application/pdf', body: Readable.from(buffer) });
    const appProperties = { reportKey };

    // 1) Cari file yang sudah ada: utama lewat appProperties (tahan terhadap ganti nama kategori),
    //    cadangan lewat nama file (mengadopsi PDF lama dengan nama yang sama).
    const base = `'${folderId}' in parents and trashed = false and mimeType = 'application/pdf'`;
    let found = await drive.files.list({
        q: `${base} and appProperties has { key='reportKey' and value='${reportKey}' }`,
        fields: 'files(id, name, createdTime)',
        orderBy: 'createdTime',
        pageSize: 10,
        spaces: 'drive'
    });
    let candidates = (found.data && found.data.files) || [];
    if (candidates.length === 0) {
        found = await drive.files.list({
            q: `${base} and name = '${fileName.replace(/'/g, "\\'")}'`,
            fields: 'files(id, name, createdTime)',
            orderBy: 'createdTime',
            pageSize: 10,
            spaces: 'drive'
        });
        candidates = (found.data && found.data.files) || [];
    }

    let action;
    let fileId;
    let result;
    if (candidates.length > 0) {
        // 2a) SUDAH ADA -> perbarui konten file yang sama berdasarkan File ID (bukan hapus + buat ulang).
        fileId = candidates[0].id;
        result = await drive.files.update({
            fileId,
            requestBody: { name: fileName, appProperties },
            media: media(),
            fields: 'id, name, webViewLink'
        });
        action = 'updated';
    } else {
        // 2b) BELUM ADA -> buat file baru.
        result = await drive.files.create({
            requestBody: { name: fileName, parents: [folderId], mimeType: 'application/pdf', appProperties },
            media: media(),
            fields: 'id, name, webViewLink'
        });
        fileId = result.data && result.data.id;
        action = 'created';
    }
    if (!fileId) throw new Error('Google Drive tidak mengembalikan File ID.');

    // 3) Verifikasi: file benar-benar ada di Drive, bukan di tempat sampah, dan ukurannya sama dengan PDF yang dikirim.
    const check = await drive.files.get({ fileId, fields: 'id, name, size, mimeType, trashed, webViewLink' });
    const d = check.data || {};
    if (d.id !== fileId || d.trashed || Number(d.size) !== buffer.length || d.mimeType !== 'application/pdf') {
        throw new Error('Verifikasi file di Google Drive gagal (ukuran/tipe tidak sesuai).');
    }

    return {
        action,
        fileId,
        fileName: d.name || fileName,
        webViewLink: d.webViewLink || (result.data && result.data.webViewLink) || null,
        duplicates: Math.max(0, candidates.length - 1)
    };
}

let cachedPdfFolderId = null;
function createDefaultDrive() {
    const { getDriveClient, getOrCreateFolder } = require('../../lib/drive/googleDriveService');
    return {
        async upsertReportPdf(params) {
            const drive = await getDriveClient();
            if (!cachedPdfFolderId) {
                const mainId = await getOrCreateFolder(drive, MAIN_FOLDER_NAME);
                cachedPdfFolderId = await getOrCreateFolder(drive, PDF_FOLDER_NAME, mainId);
            }
            return upsertReportPdfWith(drive, cachedPdfFolderId, params);
        }
    };
}

// ---------- handler ----------

// Cegah dua permintaan bersamaan untuk kombinasi yang sama membuat file ganda (dalam satu proses server).
const inFlight = new Map();

function createReportHandler(deps) {
    const { requireAdmin, getSupabaseClient, drive, now = () => new Date() } = deps;

    async function fetchCategory(sb, categoryId) {
        const { data, error } = await sb.from('categories').select('id, name').eq('id', categoryId).maybeSingle();
        if (error) throw new ReportError(500, 'DB_READ_FAILED', 'Gagal membaca data kategori.');
        if (!data) throw new ReportError(404, 'CATEGORY_NOT_FOUND', 'Kategori tidak ditemukan.');
        return data;
    }

    // Ambil SELURUH transaksi sesuai filter (berhalaman 1000 baris), bukan hanya yang tampil di tabel admin.
    async function fetchAllTransactions(sb, categoryId, month, year) {
        const { start, end } = monthRange(month, year);
        const all = [];
        for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
            const { data, error } = await sb
                .from('transactions')
                .select('id, amount, type, description, transaction_date, created_at')
                .eq('category_id', categoryId)
                .gte('transaction_date', start)
                .lt('transaction_date', end)
                .order('transaction_date', { ascending: true })
                .order('created_at', { ascending: true })
                .order('id', { ascending: true })
                .range(from, from + PAGE_SIZE - 1);
            if (error) throw new ReportError(500, 'DB_READ_FAILED', 'Gagal membaca data transaksi. PDF tidak dibuat.');
            const rows = data || [];
            all.push(...rows);
            if (rows.length < PAGE_SIZE) return all;
        }
        throw new ReportError(500, 'TOO_MANY_ROWS', 'Jumlah transaksi melebihi batas laporan.');
    }

    async function generate(sb, { month, year, categoryId }) {
        const category = await fetchCategory(sb, categoryId);
        const transactions = await fetchAllTransactions(sb, categoryId, month, year);

        let rendered;
        try {
            rendered = await renderReportPdf({
                categoryName: category.name, month, year, transactions, printedAt: now()
            });
        } catch (err) {
            console.error('[Report] Gagal membuat PDF:', err.message);
            throw new ReportError(500, 'PDF_RENDER_FAILED', 'Gagal membuat PDF. Tidak ada file yang diubah di Google Drive.');
        }

        const fileName = buildReportFileName(category.name, month, year);
        const reportKey = `${categoryId}_${year}-${String(month).padStart(2, '0')}`;

        let uploaded;
        try {
            uploaded = await drive.upsertReportPdf({ reportKey, fileName, buffer: rendered.buffer });
        } catch (err) {
            console.error('[Report] Upload/update PDF ke Google Drive gagal:', err.message);
            throw new ReportError(502, 'DRIVE_FAILED',
                'Gagal menyimpan PDF ke Google Drive. PDF belum dibuat/diperbarui; coba lagi.');
        }
        if (!uploaded || !uploaded.fileId) {
            throw new ReportError(502, 'DRIVE_FAILED',
                'Gagal menyimpan PDF ke Google Drive. PDF belum dibuat/diperbarui; coba lagi.');
        }

        const body = {
            status: 'success',
            action: uploaded.action,
            file_id: uploaded.fileId,
            file_name: uploaded.fileName,
            web_view_link: uploaded.webViewLink,
            period: `${MONTH_NAMES[month - 1]} ${year}`,
            category: category.name,
            transaction_count: transactions.length,
            pages: rendered.pageCount,
            totals: {
                income_cents: rendered.totals.incomeCents,
                expense_cents: rendered.totals.expenseCents,
                balance_cents: rendered.totals.balanceCents
            }
        };
        if (uploaded.duplicates > 0) {
            body.warning = `Ditemukan ${uploaded.duplicates} file ganda untuk kombinasi ini di Google Drive. ` +
                'File tertua yang diperbarui; hapus duplikat secara manual.';
        }
        return body;
    }

    return async function reportHandler(req, res) {
        const method = (req.method || 'GET').toUpperCase();
        if (method !== 'POST') {
            res.setHeader('Allow', 'POST');
            return sendJson(res, 405, { error: 'Method tidak diizinkan.' });
        }
        // Autentikasi admin SEBELUM membaca body atau menyentuh DB/Drive.
        return requireAdmin(req, res, async () => {
            let lockKey = null;
            let locked = false;
            try {
                const params = validateParams(await readJsonBody(req));
                lockKey = `${params.categoryId}_${params.year}-${params.month}`;
                if (inFlight.has(lockKey)) {
                    throw new ReportError(409, 'IN_PROGRESS', 'PDF untuk kombinasi ini sedang diproses. Tunggu sebentar.');
                }
                inFlight.set(lockKey, true);
                locked = true;
                const token = String(req.headers['authorization'] || '').split(' ')[1];
                const sb = getSupabaseClient(token);
                return sendJson(res, 200, await generate(sb, params));
            } catch (err) {
                if (err instanceof ReportError) {
                    return sendJson(res, err.status, { error: err.message, code: err.code });
                }
                console.error('[Report] Error tak terduga:', err.message);
                return sendJson(res, 500, { error: 'Terjadi kesalahan pada server.' });
            } finally {
                if (locked) inFlight.delete(lockKey);
            }
        });
    };
}

function createDefaultHandler() {
    const { requireAdmin, getSupabaseClient } = require('../../lib/drive/authMiddleware');
    return createReportHandler({ requireAdmin, getSupabaseClient, drive: createDefaultDrive() });
}

let defaultHandler = null;
module.exports = (req, res) => {
    if (!defaultHandler) defaultHandler = createDefaultHandler();
    return defaultHandler(req, res);
};
module.exports.createReportHandler = createReportHandler;
module.exports.upsertReportPdfWith = upsertReportPdfWith;
module.exports.monthRange = monthRange;
