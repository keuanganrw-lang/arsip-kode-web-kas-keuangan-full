const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');
const readline = require('readline');

// Skrip utilitas bootstrap aman untuk menangkap refresh token dan menyimpannya ke .env.local
// TANPA mencetak nilai token mentah ke terminal publik.

const ENV_LOCAL_PATH = path.join(__dirname, '../../.env.local');

// Load .env.local manually without dotenv package
if (fs.existsSync(ENV_LOCAL_PATH)) {
    const envFileContent = fs.readFileSync(ENV_LOCAL_PATH, 'utf8');
    envFileContent.split(/\r?\n/).forEach(line => {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#')) {
            const eqIndex = trimmed.indexOf('=');
            if (eqIndex !== -1) {
                const key = trimmed.substring(0, eqIndex).trim();
                let val = trimmed.substring(eqIndex + 1).trim();
                // Remove optional surrounding quotes
                if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith('\'') && val.endsWith('\''))) {
                    val = val.slice(1, -1);
                }
                if (!process.env[key]) {
                    process.env[key] = val;
                }
            }
        }
    });
}

async function bootstrap() {
    console.log('=== Bootstrap Lokal Aman Google OAuth 2.0 Kas RW 08 ===');
    
    // 1. Periksa file .gitignore
    const gitignorePath = path.join(__dirname, '../../.gitignore');
    if (fs.existsSync(gitignorePath)) {
        const gitignoreContent = fs.readFileSync(gitignorePath, 'utf8');
        if (!gitignoreContent.includes('.env.local')) {
            console.log('[PERINGATAN] .env.local belum terdaftar di .gitignore. Menambahkan otomatis...');
            fs.appendFileSync(gitignorePath, '\n.env.local\n');
        } else {
            console.log('[OK] .env.local sudah terdaftar di .gitignore.');
        }
    }

    // 2. Periksa variabel di environment
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/api/drive/callback';

    if (!clientId || !clientSecret) {
        console.error('[GAGAL] GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET belum diset di environment / .env.local');
        console.log('Silakan buat file .env.local berisi:\nGOOGLE_CLIENT_ID=xxx\nGOOGLE_CLIENT_SECRET=xxx\nGOOGLE_REDIRECT_URI=http://localhost:3000/api/drive/callback\nOAUTH_STATE_SECRET=<random_hex_32_bytes>');
        process.exit(1);
    }

    const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
    const authUrl = oauth2Client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: ['https://www.googleapis.com/auth/drive.file']
    });

    console.log('\nLangkah Autentikasi Manual:');
    console.log('1. Buka URL berikut di browser Anda:\n');
    console.log(authUrl);
    console.log('\n2. Berikan izin akses Google Drive.');
    console.log('3. Setelah dialihkan ke URL redirect (yang mungkin gagal load di localhost jika server belum aktif),');
    console.log('   salin parameter "code" dari URL address bar browser.');

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });

    rl.question('\nMasukkan authorization code dari URL callback: async (code) => {}', async (code) => {
        rl.close();
        if (!code || code.trim() === '') {
            console.error('[GAGAL] Authorization code kosong.');
            process.exit(1);
        }

        try {
            console.log('Menukar authorization code dengan token...');
            const { tokens } = await oauth2Client.getToken(code.trim());

            if (tokens.refresh_token) {
                // Simpan ke .env.local dengan aman (tidak mencetak nilainya ke konsol)
                let envContent = '';
                if (fs.existsSync(ENV_LOCAL_PATH)) {
                    envContent = fs.readFileSync(ENV_LOCAL_PATH, 'utf8');
                }

                if (envContent.includes('GOOGLE_REFRESH_TOKEN=')) {
                    envContent = envContent.replace(/GOOGLE_REFRESH_TOKEN=.*/g, `GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}`);
                } else {
                    envContent += `\nGOOGLE_REFRESH_TOKEN=${tokens.refresh_token}\n`;
                }

                fs.writeFileSync(ENV_LOCAL_PATH, envContent, { mode: 0o600 }); // Permission ketat
                console.log('[SUKSES] Refresh token berhasil disimpan secara aman ke .env.local!');
                console.log('[INFO] Nilai token disembunyikan demi keamanan. Pastikan .env.local tidak di-commit ke git.');
            } else {
                console.warn('[PERINGATAN] Google tidak mengembalikan refresh_token baru (kemungkinan akun sudah pernah memberi izin sebelumnya). Pastikan prompt=consent atau gunakan token yang sudah ada.');
            }
        } catch (err) {
            console.error('[GAGAL] Gagal menukar token:', err.message);
            process.exit(1);
        }
    });
}

if (require.main === module) {
    bootstrap();
}
