// Validasi file nota (JPG/JPEG/PNG/WebP): ukuran, ekstensi, MIME type, dan magic bytes.
// Modul murni tanpa dependensi eksternal agar mudah diuji.

// Batas 4 MB agar tetap di bawah batas body 4,5 MB fungsi serverless Vercel.
const MAX_NOTA_BYTES = 4 * 1024 * 1024;

const ALLOWED = {
    'image/jpeg': { exts: ['jpg', 'jpeg'] },
    'image/png': { exts: ['png'] },
    'image/webp': { exts: ['webp'] }
};

class NotaError extends Error {
    constructor(status, code, message) {
        super(message);
        this.name = 'NotaError';
        this.status = status;
        this.code = code;
    }
}

function detectMimeFromSignature(buf) {
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
        return 'image/jpeg';
    }
    if (buf.length >= 8 &&
        buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
        buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
        return 'image/png';
    }
    if (buf.length >= 12 &&
        buf.toString('ascii', 0, 4) === 'RIFF' &&
        buf.toString('ascii', 8, 12) === 'WEBP') {
        return 'image/webp';
    }
    return null;
}

function sanitizeFileName(name) {
    let base = String(name || '').split(/[\\/]/).pop() || '';
    base = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
    if (base.length > 80) {
        const dot = base.lastIndexOf('.');
        const ext = dot > 0 ? base.slice(dot) : '';
        base = base.slice(0, 80 - ext.length) + ext;
    }
    return base;
}

/**
 * @returns {{mime:string, ext:string, size:number, safeName:string}}
 * @throws {NotaError}
 */
function validateNotaFile(buffer, declaredMime, originalName) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new NotaError(400, 'EMPTY_FILE', 'File nota kosong atau tidak terbaca.');
    }
    if (buffer.length > MAX_NOTA_BYTES) {
        throw new NotaError(413, 'FILE_TOO_LARGE', 'Ukuran file nota maksimal 4 MB.');
    }

    const mime = String(declaredMime || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED[mime]) {
        throw new NotaError(415, 'BAD_MIME', 'Tipe file tidak didukung. Gunakan JPG, JPEG, PNG, atau WebP.');
    }

    const safeName = sanitizeFileName(originalName);
    const dot = safeName.lastIndexOf('.');
    const ext = dot >= 0 ? safeName.slice(dot + 1).toLowerCase() : '';
    if (!ALLOWED[mime].exts.includes(ext)) {
        throw new NotaError(415, 'BAD_EXTENSION', 'Ekstensi file tidak sesuai. Gunakan .jpg, .jpeg, .png, atau .webp.');
    }

    const detected = detectMimeFromSignature(buffer);
    if (!detected || detected !== mime) {
        throw new NotaError(415, 'BAD_SIGNATURE', 'Isi file bukan gambar JPG/PNG/WebP yang valid.');
    }

    return { mime, ext, size: buffer.length, safeName };
}

module.exports = {
    MAX_NOTA_BYTES,
    ALLOWED_MIME_TYPES: Object.keys(ALLOWED),
    NotaError,
    detectMimeFromSignature,
    sanitizeFileName,
    validateNotaFile
};
