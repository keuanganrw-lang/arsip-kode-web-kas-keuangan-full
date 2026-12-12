# Dokumentasi Keamanan & Bootstrap OAuth 2.0 (Google Drive API)

Untuk mengaktifkan integrasi Google Drive menggunakan Google OAuth 2.0 Web Application (dengan akun Gmail pribadi sebagai pemilik Drive), ikuti panduan keamanan dan bootstrap berikut:

## 1. Konfigurasi Google Cloud Console & Redirect URI
1. Buka [Google Cloud Console](https://console.cloud.google.com/).
2. Buat Project baru.
3. Aktifkan **Google Drive API**.
4. Konfigurasikan **OAuth Consent Screen** (tambahkan email Anda ke Test Users jika app berstatus Testing).
5. Buat **Credentials** -> **OAuth client ID** (Web application).
6. Tambahkan Authorized redirect URIs **secara identik** dengan konfigurasi domain Anda (contoh: `https://<domain-anda>.vercel.app/api/drive/callback` atau `http://localhost:3000/api/drive/callback`).

## 2. Environment Variables yang Wajib Diset di Vercel
```env
GOOGLE_CLIENT_ID=your_google_client_id_here
GOOGLE_CLIENT_SECRET=your_google_client_secret_here
GOOGLE_REDIRECT_URI=https://<domain-anda>.vercel.app/api/drive/callback
GOOGLE_REFRESH_TOKEN=your_oauth_refresh_token_here
OAUTH_STATE_SECRET=your_long_random_secure_secret_string_min_32_chars
NODE_ENV=production
```
*Catatan Keamanan*: `OAUTH_STATE_SECRET` wajib diisi minimal 32 karakter di environment production. Aplikasi akan menolak berjalan jika secret tidak memenuhi standar keamanan.

## 3. Mekanisme Keamanan OAuth State & Anti-Replay
- **HMAC Signed State**: State otorisasi ditandatangani secara kriptografis menggunakan `crypto.createHmac` dengan secret `OAUTH_STATE_SECRET` dan divalidasi menggunakan `crypto.timingSafeEqual` untuk mencegah serangan timing attack dan manipulasi state.
- **HttpOnly, Secure, SameSite=Lax Cookie (__Host- prefix)**: State disimpan dalam cookie berflag `HttpOnly` dengan prefiks `__Host-` pada HTTPS guna mencegah pembacaan oleh JavaScript client-side (XSS) dan pembajakan cookie.
- **Anti-Replay / One-Time Use**: Cookie state **selalu dihapus** (`Max-Age=0`) di awal proses callback (pada blok `res.setHeader('Set-Cookie', ...)`), baik proses otorisasi berhasil maupun gagal, mencegah serangan replay berulang.

## 4. Prosedur Manual Bootstrap Refresh Token yang Aman
Karena serverless function Vercel bersifat read-only dan tidak dapat menulis file `.env` secara otomatis di produksi:
1. Jalankan server lokal (`npm run start` atau `vercel dev`) dengan menyetel `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, dan `GOOGLE_REDIRECT_URI` lokal.
2. Akses endpoint `/api/drive/auth` di browser Anda untuk melakukan login Google pertama kali dan memberikan izin akses Drive.
3. Setelah dialihkan ke `/api/drive/callback`, server akan menukar authorization code dengan token.
4. Salin `refresh_token` yang diterima pada log terminal lokal Anda (token tidak pernah dicetak ke respons HTTP publik).
5. Tambahkan `GOOGLE_REFRESH_TOKEN` secara manual ke **Vercel Environment Variables** melalui dashboard Vercel.
6. Pastikan file token lokal / `.env` tidak pernah di-commit ke repository Git (tambahkan ke `.gitignore`).
