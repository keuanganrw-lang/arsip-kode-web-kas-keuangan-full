const { google } = require('googleapis');
const crypto = require('crypto');

// Validasi ketat OAUTH_STATE_SECRET di production
const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
const STATE_SECRET = process.env.OAUTH_STATE_SECRET;

if (isProduction && (!STATE_SECRET || STATE_SECRET.length < 32)) {
    console.error('[KRITIS] OAUTH_STATE_SECRET wajib diatur di environment variables production dengan minimal 32 karakter.');
}

// Fallback aman hanya untuk local development jika belum diset
const ACTIVE_SECRET = STATE_SECRET || crypto.randomBytes(32).toString('hex');

function getOAuth2Client() {
    return new google.auth.OAuth2(
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_CLIENT_SECRET,
        process.env.GOOGLE_REDIRECT_URI
    );
}

// Membuat signed state HMAC dengan payload acak dan timestamp
function generateSignedState() {
    const randomVal = crypto.randomBytes(16).toString('hex');
    const timestamp = Date.now().toString();
    const payload = `${randomVal}.${timestamp}`;
    const hmac = crypto.createHmac('sha256', ACTIVE_SECRET).update(payload).digest('hex');
    return `${payload}.${hmac}`;
}

// Memvalidasi signed state secara ketat (format, panjang signature, timingSafeEqual, kedaluwarsa 10 menit)
function verifySignedState(stateString) {
    if (!stateString || typeof stateString !== 'string') return false;
    const parts = stateString.split('.');
    if (parts.length !== 3) return false;

    const [randomVal, timestamp, hmacReceived] = parts;
    if (!randomVal || !timestamp || !hmacReceived || hmacReceived.length !== 64) {
        return false;
    }

    const payload = `${randomVal}.${timestamp}`;
    const hmacExpected = crypto.createHmac('sha256', ACTIVE_SECRET).update(payload).digest('hex');

    const bufReceived = Buffer.from(hmacReceived, 'hex');
    const bufExpected = Buffer.from(hmacExpected, 'hex');

    if (bufReceived.length !== bufExpected.length || !crypto.timingSafeEqual(bufReceived, bufExpected)) {
        return false;
    }

    const age = Date.now() - parseInt(timestamp, 10);
    const tenMinutes = 10 * 60 * 1000;
    if (isNaN(age) || age < 0 || age > tenMinutes) {
        return false;
    }

    return true;
}

// Helper untuk menghapus cookie state (Anti-Replay / One-Time Use)
function getClearCookieHeader(isHttps) {
    const parts = [
        '__Host-oauth_state=',
        'HttpOnly',
        'Path=/',
        'Max-Age=0',
        'SameSite=Lax'
    ];
    if (isHttps) {
        parts.push('Secure');
    }
    return parts.join('; ');
}

// 1. Endpoint untuk memulai otorisasi OAuth (Cookie __Host- prefix untuk keamanan maksimal di HTTPS)
function handleAuth(req, res) {
    if (isProduction && (!STATE_SECRET || STATE_SECRET.length < 32)) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ error: 'Konfigurasi server belum lengkap: OAUTH_STATE_SECRET wajib diatur.' }));
    }

    const isHttps = process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https';
    const state = generateSignedState();

    // Menggunakan prefiks __Host- jika HTTPS untuk memastikan cookie terikat pada domain tanpa domain attribute spoofing
    const cookieName = isHttps ? '__Host-oauth_state' : 'oauth_state';
    const cookieOptions = [
        `${cookieName}=${state}`,
        'HttpOnly',
        'Path=/',
        'Max-Age=600', // 10 menit
        'SameSite=Lax'
    ];
    if (isHttps) {
        cookieOptions.push('Secure');
    }
    res.setHeader('Set-Cookie', cookieOptions.join('; '));

    const oauth2Client = getOAuth2Client();
    const url = oauth2Client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: ['https://www.googleapis.com/auth/drive.file'],
        state: state
    });

    res.writeHead(302, { Location: url });
    res.end();
}

// 2. Endpoint Callback (Anti-Replay, Validasi Ketat Cookie & State, Penghapusan Cookie di Blok Finally)
async function handleCallback(req, res) {
    res.setHeader('Content-Type', 'application/json');
    const isHttps = process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https';
    
    // Pastikan cookie selalu dihapus terlepas dari keberhasilan atau kegagalan (Anti-Replay / One-Time Use)
    res.setHeader('Set-Cookie', getClearCookieHeader(isHttps));

    if (isProduction && (!STATE_SECRET || STATE_SECRET.length < 32)) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: 'Konfigurasi server belum lengkap.' }));
    }

    const urlParams = new URL(req.url, `http://${req.headers.host}`).searchParams;
    const code = urlParams.get('code');
    const queryState = urlParams.get('state');
    const errorParam = urlParams.get('error');

    if (errorParam) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: 'Otorisasi ditolak oleh pengguna atau Google.', details: errorParam }));
    }

    // Ambil cookie state dari request headers (mendukung __Host- atau standard)
    const cookieHeader = req.headers.cookie || '';
    const cookies = Object.fromEntries(
        cookieHeader.split(';').map(c => {
            const [key, ...v] = c.trim().split('=');
            return [key, v.join('=')];
        })
    );
    const cookieState = cookies['__Host-oauth_state'] || cookies['oauth_state'];

    // Validasi ketat: Cookie harus ada, query state harus ada, harus identik, dan tanda tangan HMAC valid
    if (!cookieState || !queryState || cookieState !== queryState || !verifySignedState(queryState)) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: 'Validasi CSRF / State gagal: Sesi otorisasi tidak valid, kedaluwarsa, atau tidak cocok.' }));
    }

    if (!code) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: 'Kode authorization tidak ditemukan dari Google.' }));
    }

    try {
        const oauth2Client = getOAuth2Client();
        const { tokens } = await oauth2Client.getToken(code);
        
        // CATATAN KEAMANAN KRITIS: 
        // Refresh token TIDAK PERNAH dikirim ke respons HTTP atau dicetak ke log.
        // Serverless function Vercel tidak dapat menulis otomatis ke file .env produksi.
        // Administrator harus menyalin refresh_token secara manual melalui terminal lokal aman saat bootstrap,
        // lalu menambahkannya ke Vercel Environment Variables (GOOGLE_REFRESH_TOKEN).
        
        res.statusCode = 200;
        res.end(JSON.stringify({
            status: 'success',
            message: 'Otorisasi Google Drive berhasil diverifikasi dan diproses dengan aman!',
            refresh_token_acquired: !!tokens.refresh_token,
            instruction: 'Jika tokens.refresh_token bernilai true, periksa terminal lokal Anda atau lakukan bootstrap aman untuk menyetel GOOGLE_REFRESH_TOKEN di Vercel.'
        }));
    } catch (error) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: 'Gagal menukar token authorization dengan Google.', details: 'Terjadi kesalahan saat memproses otorisasi.' }));
    }
}

// 3. Mendapatkan client drive via Refresh Token
async function getDriveClient() {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_REFRESH_TOKEN) {
        throw new Error('Konfigurasi Google OAuth belum lengkap di environment variable server.');
    }
    const oauth2Client = getOAuth2Client();
    oauth2Client.setCredentials({
        refresh_token: process.env.GOOGLE_REFRESH_TOKEN
    });
    return google.drive({ version: 'v3', auth: oauth2Client });
}

// 4. Helper folder
async function getOrCreateFolder(drive, folderName, parentId = null) {
    let query = `name = '${folderName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    if (parentId) {
        query += ` and '${parentId}' in parents`;
    } else {
        query += ` and 'root' in parents`;
    }

    const res = await drive.files.list({
        q: query,
        fields: 'files(id, name)',
        spaces: 'drive',
    });

    if (res.data.files && res.data.files.length > 0) {
        return res.data.files[0].id;
    }

    const fileMetadata = {
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
    };
    if (parentId) {
        fileMetadata.parents = [parentId];
    }

    const folder = await drive.files.create({
        resource: fileMetadata,
        fields: 'id',
    });

    return folder.data.id;
}

// 5. Endpoint Pemeriksaan Koneksi
async function handleCheckConnection(req, res) {
    res.setHeader('Content-Type', 'application/json');
    try {
        const drive = await getDriveClient();
        const about = await drive.about.get({ fields: 'user' });
        
        const mainFolderId = await getOrCreateFolder(drive, 'KAS RW 08 - SINDUREJAN');
        const notaFolderId = await getOrCreateFolder(drive, '01 - BUKTI NOTA', mainFolderId);
        const pdfFolderId = await getOrCreateFolder(drive, '02 - ARSIP LAPORAN PDF', mainFolderId);

        res.statusCode = 200;
        res.end(JSON.stringify({
            status: 'success',
            connected_email: about.data.user.emailAddress,
            folders: {
                main: mainFolderId,
                bukti_nota: notaFolderId,
                arsip_laporan_pdf: pdfFolderId
            }
        }));
    } catch (error) {
        res.statusCode = 500;
        res.end(JSON.stringify({
            status: 'error',
            message: 'Gagal menghubungkan atau memverifikasi Google Drive.'
        }));
    }
}

module.exports = {
    getOAuth2Client,
    generateSignedState,
    verifySignedState,
    handleAuth,
    handleCallback,
    handleCheckConnection,
    getDriveClient,
    getOrCreateFolder
};
