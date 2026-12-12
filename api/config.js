// Vercel Serverless Function /api/config.js
// Mengembalikan HANYA SUPABASE_URL dan SUPABASE_ANON_KEY secara aman.

module.exports = (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/json');

    const SUPABASE_URL = process.env.SUPABASE_URL || '';
    const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';

    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ 
            error: 'Konfigurasi Supabase belum lengkap di environment variable server.' 
        }));
    }

    res.statusCode = 200;
    res.end(JSON.stringify({
        SUPABASE_URL,
        SUPABASE_ANON_KEY
    }));
};
