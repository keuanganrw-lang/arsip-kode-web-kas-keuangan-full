const { Readable } = require('stream');
const { getDriveClient, getOrCreateFolder } = require('./googleDriveService');

const MAIN_FOLDER_NAME = 'KAS RW 08 - SINDUREJAN';
const NOTA_FOLDER_NAME = '01 - BUKTI NOTA';

let cachedNotaFolderId = null;

async function getNotaFolderId(drive) {
    if (cachedNotaFolderId) return cachedNotaFolderId;
    const mainFolderId = await getOrCreateFolder(drive, MAIN_FOLDER_NAME);
    cachedNotaFolderId = await getOrCreateFolder(drive, NOTA_FOLDER_NAME, mainFolderId);
    return cachedNotaFolderId;
}

function isNotFound(err) {
    return !!err && (err.code === 404 || err.status === 404 || (err.response && err.response.status === 404));
}

/**
 * Upload nota ke folder '01 - BUKTI NOTA'. Melempar error jika gagal
 * (pemanggil bertanggung jawab menangani kegagalan).
 * @returns {{fileId:string, webViewLink:string|null, fileName:string}}
 */
async function uploadNotaToDrive(fileBuffer, originalName, mimeType) {
    if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
        throw new Error('Buffer nota kosong.');
    }
    const drive = await getDriveClient();
    const notaFolderId = await getNotaFolderId(drive);

    const safe = (originalName || 'nota').replace(/[^a-zA-Z0-9._-]/g, '_');
    const fileName = `${Date.now()}_${safe}`;

    const res = await drive.files.create({
        requestBody: { name: fileName, parents: [notaFolderId] },
        media: { mimeType, body: Readable.from(fileBuffer) },
        fields: 'id, webViewLink'
    });

    return {
        fileId: res.data.id,
        webViewLink: res.data.webViewLink || null,
        fileName
    };
}

/** Hapus file nota dari Drive. File yang sudah tidak ada dianggap berhasil. */
async function deleteNotaFromDrive(fileId) {
    const drive = await getDriveClient();
    try {
        await drive.files.delete({ fileId });
    } catch (err) {
        if (!isNotFound(err)) throw err;
    }
}

/** Stream isi file nota dari Drive (privat, tidak dibagikan publik). */
async function downloadNotaStream(fileId) {
    const drive = await getDriveClient();
    const res = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'stream' });
    return res.data;
}

/** Pastikan file berada di folder '01 - BUKTI NOTA' (dipakai untuk pembersihan yatim). */
async function isFileInNotaFolder(fileId) {
    const drive = await getDriveClient();
    const notaFolderId = await getNotaFolderId(drive);
    try {
        const res = await drive.files.get({ fileId, fields: 'id, parents, trashed' });
        return !!(res.data.parents && res.data.parents.includes(notaFolderId));
    } catch (err) {
        if (isNotFound(err)) return false;
        throw err;
    }
}

module.exports = {
    uploadNotaToDrive,
    deleteNotaFromDrive,
    downloadNotaStream,
    isFileInNotaFolder,
    isNotFound
};
