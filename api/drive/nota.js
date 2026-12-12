// Endpoint nota transaksi (khusus admin):
//   POST   /api/drive/nota?transaction_id=<uuid>   upload / ganti nota (body = bytes gambar)
//   DELETE /api/drive/nota?transaction_id=<uuid>   hapus nota dari transaksi
//   DELETE /api/drive/nota?file_id=<driveId>       bersihkan file yatim (hanya jika tidak dirujuk transaksi)
//   GET    /api/drive/nota?transaction_id=<uuid>   tampilkan gambar nota (stream dari Drive)
// Semua method wajib token admin. Operasi DB memakai token admin (RLS tetap berlaku);
// tidak ada service-role key. Kredensial Google hanya ada di server.

const { MAX_NOTA_BYTES, NotaError, validateNotaFile } = require('../../lib/drive/notaValidation');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,128}$/;
const NOTA_COLS = 'id, nota_drive_file_id, nota_file_name, nota_mime_type';

function sendJson(res, status, body) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
}

async function readBody(req, maxBytes) {
    const declared = parseInt(req.headers['content-length'] || '0', 10);
    if (declared > maxBytes) {
        throw new NotaError(413, 'FILE_TOO_LARGE', 'Ukuran file nota maksimal 4 MB.');
    }
    // Runtime tertentu (mis. Vercel) sudah mem-parse body octet-stream menjadi Buffer.
    if (Buffer.isBuffer(req.body)) {
        if (req.body.length > maxBytes) {
            throw new NotaError(413, 'FILE_TOO_LARGE', 'Ukuran file nota maksimal 4 MB.');
        }
        return req.body;
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
        total += chunk.length;
        if (total > maxBytes) {
            throw new NotaError(413, 'FILE_TOO_LARGE', 'Ukuran file nota maksimal 4 MB.');
        }
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

function decodeHeader(value) {
    try { return decodeURIComponent(String(value || '')); } catch (_) { return ''; }
}

function createNotaHandler(deps) {
    const { requireAdmin, getSupabaseClient, drive } = deps;

    async function fetchTx(sb, txId) {
        const { data, error } = await sb.from('transactions').select(NOTA_COLS).eq('id', txId).maybeSingle();
        if (error) throw new NotaError(500, 'DB_READ_FAILED', 'Gagal membaca data transaksi.');
        if (!data) throw new NotaError(404, 'TX_NOT_FOUND', 'Transaksi tidak ditemukan.');
        return data;
    }

    // Update DB dengan syarat nota lama belum berubah (optimistic check). Mengembalikan true jika 1 baris ter-update.
    async function updateNotaRef(sb, txId, oldFileId, fields) {
        let q = sb.from('transactions').update(fields).eq('id', txId);
        q = oldFileId ? q.eq('nota_drive_file_id', oldFileId) : q.is('nota_drive_file_id', null);
        const { data, error } = await q.select('id');
        if (error) return false;
        return Array.isArray(data) && data.length === 1;
    }

    async function tryDeleteDriveFile(fileId, context) {
        try {
            await drive.deleteNota(fileId);
            return true;
        } catch (err) {
            // File yatim: tercatat di log server agar bisa dibersihkan manual / lewat DELETE ?file_id=
            console.error(`[Nota] FILE YATIM di Google Drive (${context}): fileId=${fileId} - ${err.message}`);
            return false;
        }
    }

    async function handleUpload(req, res, sb, txId) {
        const buffer = await readBody(req, MAX_NOTA_BYTES);
        const file = validateNotaFile(
            buffer,
            req.headers['x-nota-mime'],
            decodeHeader(req.headers['x-nota-filename'])
        );
        const tx = await fetchTx(sb, txId);
        const oldFileId = tx.nota_drive_file_id || null;

        let uploaded;
        try {
            uploaded = await drive.uploadNota(buffer, file.safeName, file.mime);
        } catch (err) {
            console.error('[Nota] Upload ke Google Drive gagal:', err.message);
            throw new NotaError(502, 'DRIVE_UPLOAD_FAILED', 'Gagal mengunggah nota ke Google Drive. Data lama tidak diubah.');
        }
        if (!uploaded || !uploaded.fileId) {
            throw new NotaError(502, 'DRIVE_UPLOAD_FAILED', 'Gagal mengunggah nota ke Google Drive. Data lama tidak diubah.');
        }

        const fields = {
            nota_drive_file_id: uploaded.fileId,
            nota_drive_url: uploaded.webViewLink || null,
            nota_file_name: file.safeName,
            nota_mime_type: file.mime,
            nota_size_bytes: file.size,
            nota_uploaded_at: new Date().toISOString()
        };

        const saved = await updateNotaRef(sb, txId, oldFileId, fields);
        if (!saved) {
            // DB gagal: file baru di Drive dihapus agar tidak yatim; referensi lama tetap utuh.
            const cleaned = await tryDeleteDriveFile(uploaded.fileId, 'rollback upload');
            const err = new NotaError(500, 'DB_SAVE_FAILED',
                'Gagal menyimpan referensi nota ke database. Nota lama (jika ada) tidak diubah.');
            err.extra = { orphan: !cleaned, orphan_file_id: cleaned ? undefined : uploaded.fileId };
            throw err;
        }

        const result = {
            status: 'success',
            nota: { file_name: file.safeName, mime_type: file.mime, size_bytes: file.size }
        };
        if (oldFileId && oldFileId !== uploaded.fileId) {
            const cleaned = await tryDeleteDriveFile(oldFileId, 'nota lama setelah penggantian');
            if (!cleaned) {
                result.warning = 'Nota baru tersimpan, tetapi file nota lama gagal dihapus dari Google Drive.';
                result.orphan_file_id = oldFileId;
            }
        }
        return sendJson(res, 200, result);
    }

    async function handleDeleteByTx(res, sb, txId) {
        const tx = await fetchTx(sb, txId);
        const fileId = tx.nota_drive_file_id;
        if (!fileId) return sendJson(res, 200, { status: 'success', deleted: false, message: 'Transaksi tidak memiliki nota.' });

        // Hapus referensi DB lebih dulu: jika DB gagal, file Drive tetap utuh dan tidak ada referensi rusak.
        const cleared = await updateNotaRef(sb, txId, fileId, {
            nota_drive_file_id: null,
            nota_drive_url: null,
            nota_file_name: null,
            nota_mime_type: null,
            nota_size_bytes: null,
            nota_uploaded_at: null
        });
        if (!cleared) {
            throw new NotaError(500, 'DB_SAVE_FAILED', 'Gagal menghapus referensi nota di database. Nota tidak dihapus.');
        }

        const result = { status: 'success', deleted: true };
        if (!(await tryDeleteDriveFile(fileId, 'hapus nota'))) {
            result.warning = 'Nota dihapus dari transaksi, tetapi file di Google Drive gagal dihapus.';
            result.orphan_file_id = fileId;
        }
        return sendJson(res, 200, result);
    }

    async function handleDeleteOrphan(res, sb, fileId) {
        if (!DRIVE_ID_RE.test(fileId)) throw new NotaError(400, 'BAD_FILE_ID', 'file_id tidak valid.');
        const { data, error } = await sb.from('transactions').select('id').eq('nota_drive_file_id', fileId).limit(1);
        if (error) throw new NotaError(500, 'DB_READ_FAILED', 'Gagal memeriksa referensi file.');
        if (data && data.length > 0) {
            throw new NotaError(409, 'STILL_REFERENCED', 'File masih dipakai oleh sebuah transaksi.');
        }
        let inFolder;
        try { inFolder = await drive.isInNotaFolder(fileId); } catch (err) {
            console.error('[Nota] Gagal memeriksa folder file:', err.message);
            throw new NotaError(502, 'DRIVE_FAILED', 'Gagal memeriksa file di Google Drive.');
        }
        if (!inFolder) throw new NotaError(404, 'NOT_IN_NOTA_FOLDER', 'File tidak ditemukan di folder 01 - BUKTI NOTA.');
        if (!(await tryDeleteDriveFile(fileId, 'pembersihan yatim'))) {
            throw new NotaError(502, 'DRIVE_DELETE_FAILED', 'Gagal menghapus file di Google Drive.');
        }
        return sendJson(res, 200, { status: 'success', deleted: true });
    }

    async function handleView(res, sb, txId) {
        const tx = await fetchTx(sb, txId);
        if (!tx.nota_drive_file_id) throw new NotaError(404, 'NO_NOTA', 'Transaksi ini belum memiliki nota.');
        let stream;
        try {
            stream = await drive.downloadNota(tx.nota_drive_file_id);
        } catch (err) {
            console.error('[Nota] Gagal mengambil file dari Google Drive:', err.message);
            if (drive.isNotFound && drive.isNotFound(err)) {
                throw new NotaError(404, 'DRIVE_FILE_MISSING', 'File nota tidak ditemukan di Google Drive.');
            }
            throw new NotaError(502, 'DRIVE_FAILED', 'Gagal mengambil nota dari Google Drive.');
        }
        const allowed = ['image/jpeg', 'image/png', 'image/webp'];
        res.statusCode = 200;
        res.setHeader('Content-Type', allowed.includes(tx.nota_mime_type) ? tx.nota_mime_type : 'application/octet-stream');
        res.setHeader('Content-Disposition', 'inline');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        await new Promise((resolve, reject) => {
            stream.on('error', reject);
            res.on('finish', resolve);
            res.on('close', resolve);
            stream.pipe(res);
        });
    }

    return async function notaHandler(req, res) {
        const method = (req.method || 'GET').toUpperCase();
        if (!['GET', 'POST', 'DELETE'].includes(method)) {
            res.setHeader('Allow', 'GET, POST, DELETE');
            return sendJson(res, 405, { error: 'Method tidak diizinkan.' });
        }

        // Autentikasi admin SEBELUM membaca body atau menyentuh Drive/DB.
        return requireAdmin(req, res, async () => {
            try {
                const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
                const txId = url.searchParams.get('transaction_id');
                const fileId = url.searchParams.get('file_id');
                const token = String(req.headers['authorization'] || '').split(' ')[1];
                const sb = getSupabaseClient(token);

                if (method === 'DELETE' && fileId && !txId) return await handleDeleteOrphan(res, sb, fileId);
                if (!txId || !UUID_RE.test(txId)) throw new NotaError(400, 'BAD_TX_ID', 'transaction_id tidak valid.');

                if (method === 'POST') return await handleUpload(req, res, sb, txId);
                if (method === 'DELETE') return await handleDeleteByTx(res, sb, txId);
                return await handleView(res, sb, txId);
            } catch (err) {
                if (err instanceof NotaError) {
                    if (res.headersSent) return res.end();
                    return sendJson(res, err.status, { error: err.message, code: err.code, ...(err.extra || {}) });
                }
                console.error('[Nota] Error tak terduga:', err.message);
                if (res.headersSent) return res.end();
                return sendJson(res, 500, { error: 'Terjadi kesalahan pada server.' });
            }
        });
    };
}

function createDefaultHandler() {
    const { requireAdmin, getSupabaseClient } = require('../../lib/drive/authMiddleware');
    const up = require('../../lib/drive/upload');
    return createNotaHandler({
        requireAdmin,
        getSupabaseClient,
        drive: {
            uploadNota: up.uploadNotaToDrive,
            deleteNota: up.deleteNotaFromDrive,
            downloadNota: up.downloadNotaStream,
            isInNotaFolder: up.isFileInNotaFolder,
            isNotFound: up.isNotFound
        }
    });
}

let defaultHandler = null;
module.exports = (req, res) => {
    if (!defaultHandler) defaultHandler = createDefaultHandler();
    return defaultHandler(req, res);
};
module.exports.createNotaHandler = createNotaHandler;
