const { Readable } = require('stream');
const { getDriveClient, getOrCreateFolder } = require('../../lib/drive/googleDriveService');
const { requireAdmin, getSupabaseClient } = require('../../lib/drive/authMiddleware');

const MAIN_FOLDER = 'KAS RW 08 - SINDUREJAN';
const PDF_FOLDER = '03 - LAMPIRAN PENGUMUMAN';
const MAX_SIZE = 4 * 1024 * 1024;

function json(res, status, data) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify(data));
}

function getId(req) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    return url.searchParams.get('announcement_id');
}

function getToken(req) {
    const header = req.headers.authorization || '';
    return header.startsWith('Bearer ') ? header.slice(7) : null;
}

function readRawBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;

        req.on('data', chunk => {
            size += chunk.length;
            if (size > MAX_SIZE) {
                reject(new Error('PDF maksimal 4 MB.'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });

        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

function safeFilename(name) {
    return (name || 'lampiran.pdf')
        .replace(/[\\/:*?"<>|\r\n]/g, '_')
        .replace(/[^a-zA-Z0-9._ -]/g, '_')
        .slice(0, 150) || 'lampiran.pdf';
}

async function getFolder(drive) {
    const main = await getOrCreateFolder(drive, MAIN_FOLDER);
    return getOrCreateFolder(drive, PDF_FOLDER, main);
}

async function ensurePublicViewerPermission(drive, fileId) {
    const listed = await drive.permissions.list({
        fileId,
        fields: 'permissions(id,type,role)'
    });

    const permissions = listed.data.permissions || [];
    const alreadyPublic = permissions.some(permission =>
        permission.type === 'anyone' && permission.role === 'reader'
    );

    if (!alreadyPublic) {
        await drive.permissions.create({
            fileId,
            requestBody: {
                type: 'anyone',
                role: 'reader'
            },
            fields: 'id'
        });
    }
}

async function getAnnouncement(supabase, id) {
    const { data, error } = await supabase
        .from('announcements')
        .select('id,status,pdf_drive_file_id,pdf_file_name')
        .eq('id', id)
        .single();

    if (error || !data) throw new Error('Pengumuman tidak ditemukan.');
    return data;
}

async function removeDriveFile(drive, fileId, folderId) {
    if (!fileId) return;

    try {
        const check = await drive.files.get({
            fileId,
            fields: 'id,parents,trashed'
        });

        if (
            check.data.trashed ||
            !check.data.parents ||
            !check.data.parents.includes(folderId)
        ) {
            throw new Error('File tidak berada di folder lampiran pengumuman.');
        }

        await drive.files.delete({ fileId });
    } catch (err) {
        if (err.code === 404 || err.status === 404) return;
        throw err;
    }
}

async function handleUpload(req, res) {
    const id = getId(req);
    if (!id) return json(res, 400, { error: 'ID pengumuman wajib diisi.' });

    const token = getToken(req);
    if (!token) return json(res, 401, { error: 'Sesi admin tidak ditemukan.' });

    const supabase = getSupabaseClient(token);
    const row = await getAnnouncement(supabase, id);

    const mime = req.headers['x-announcement-mime'] || 'application/pdf';
    if (mime !== 'application/pdf') {
        return json(res, 400, { error: 'File harus berformat PDF.' });
    }

    const buffer = await readRawBody(req);
    if (!buffer.length || buffer.length > MAX_SIZE) {
        return json(res, 400, { error: 'PDF kosong atau melebihi 4 MB.' });
    }

    if (buffer.subarray(0, 5).toString() !== '%PDF-') {
        return json(res, 400, { error: 'Isi file bukan PDF yang valid.' });
    }

    const filename = safeFilename(
        decodeURIComponent(req.headers['x-announcement-filename'] || 'lampiran.pdf')
    );

    const drive = await getDriveClient();
    const folderId = await getFolder(drive);

    // Upload file baru terlebih dahulu agar lampiran lama tidak hilang
    // jika upload file baru gagal.
    const uploaded = await drive.files.create({
        requestBody: {
            name: `${Date.now()}_${filename}`,
            parents: [folderId],
            mimeType: 'application/pdf'
        },
        media: {
            mimeType: 'application/pdf',
            body: Readable.from(buffer)
        },
        fields: 'id,name'
    });

    const newFileId = uploaded.data.id;

    try {
        await ensurePublicViewerPermission(drive, newFileId);

        const { error } = await supabase
            .from('announcements')
            .update({
                pdf_drive_file_id: newFileId,
                pdf_file_name: filename,
                pdf_mime_type: 'application/pdf',
                pdf_size_bytes: buffer.length,
                pdf_uploaded_at: new Date().toISOString()
            })
            .eq('id', id);

        if (error) throw error;
    } catch (err) {
        try {
            await drive.files.delete({ fileId: newFileId });
        } catch (_) {}
        throw err;
    }

    // Hapus lampiran lama setelah referensi baru tersimpan.
    if (row.pdf_drive_file_id && row.pdf_drive_file_id !== newFileId) {
        try {
            await removeDriveFile(drive, row.pdf_drive_file_id, folderId);
        } catch (err) {
            console.error('Gagal membersihkan PDF lama:', err.message);
        }
    }

    return json(res, 200, {
        success: true,
        file_name: filename,
        size_bytes: buffer.length
    });
}

async function handleDelete(req, res) {
    const id = getId(req);
    if (!id) return json(res, 400, { error: 'ID pengumuman wajib diisi.' });

    const token = getToken(req);
    if (!token) return json(res, 401, { error: 'Sesi admin tidak ditemukan.' });

    const supabase = getSupabaseClient(token);
    const row = await getAnnouncement(supabase, id);

    const { error } = await supabase
        .from('announcements')
        .update({
            pdf_drive_file_id: null,
            pdf_file_name: null,
            pdf_mime_type: null,
            pdf_size_bytes: null,
            pdf_uploaded_at: null
        })
        .eq('id', id);

    if (error) throw error;

    if (row.pdf_drive_file_id) {
        const drive = await getDriveClient();
        const folderId = await getFolder(drive);
        await removeDriveFile(drive, row.pdf_drive_file_id, folderId);
    }

    return json(res, 200, { success: true });
}

async function handleDownload(req, res) {
    const id = getId(req);
    if (!id) return json(res, 400, { error: 'ID pengumuman wajib diisi.' });

    // Endpoint publik hanya boleh mengakses pengumuman yang sudah diterbitkan.
    const supabase = getSupabaseClient();
    const { data: row, error } = await supabase
        .from('announcements')
        .select('id,status,pdf_drive_file_id,pdf_file_name')
        .eq('id', id)
        .eq('status', 'published')
        .single();

    if (error || !row || !row.pdf_drive_file_id) {
        return json(res, 404, { error: 'Lampiran tidak ditemukan.' });
    }

    const drive = await getDriveClient();
    const folderId = await getFolder(drive);

    const check = await drive.files.get({
        fileId: row.pdf_drive_file_id,
        fields: 'id,parents,trashed'
    });

    if (
        check.data.trashed ||
        !check.data.parents ||
        !check.data.parents.includes(folderId)
    ) {
        return json(res, 404, { error: 'Lampiran tidak tersedia.' });
    }

    // Pastikan lampiran lama juga dapat dibuka langsung melalui Google Drive.
    await ensurePublicViewerPermission(drive, row.pdf_drive_file_id);

    const result = await drive.files.get(
        { fileId: row.pdf_drive_file_id, alt: 'media' },
        { responseType: 'stream' }
    );

    const filename = safeFilename(row.pdf_file_name);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    const requestUrl = new URL(req.url, `http://${req.headers.host}`);
    const forceDownload = requestUrl.searchParams.get('download') === '1';
    res.setHeader(
        'Content-Disposition',
        `${forceDownload ? 'attachment' : 'inline'}; filename="${filename}"`
    );
    res.setHeader('Cache-Control', 'private, no-store');
    result.data.pipe(res);
}

async function handler(req, res) {
    try {
        if (req.method === 'GET') {
            return await handleDownload(req, res);
        }

        if (req.method === 'POST') {
            return await requireAdmin(req, res, () => handleUpload(req, res));
        }

        if (req.method === 'DELETE') {
            return await requireAdmin(req, res, () => handleDelete(req, res));
        }

        res.setHeader('Allow', 'GET, POST, DELETE');
        return json(res, 405, { error: 'Method tidak diizinkan.' });
    } catch (err) {
        console.error('Announcement PDF error:', err);
        if (!res.headersSent) {
            return json(res, 500, { error: err.message || 'Terjadi kesalahan server.' });
        }
        res.destroy(err);
    }
}

handler.config = { api: { bodyParser: false } };

module.exports = handler;
