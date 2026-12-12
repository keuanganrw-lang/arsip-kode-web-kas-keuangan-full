// Konfigurasi Supabase Client untuk Vanilla JS menggunakan CDN Supabase JS
// Mengambil konfigurasi secara dinamis dari endpoint /api/config

let supabase = null;

async function initSupabase() {
    try {
        const response = await fetch('/api/config');
        if (!response.ok) {
            throw new Error('Gagal memuat konfigurasi Supabase dari server.');
        }
        const config = await response.json();
        
        if (!config.SUPABASE_URL || !config.SUPABASE_ANON_KEY) {
            console.error('Konfigurasi Supabase kosong atau tidak lengkap.');
            return null;
        }

        if (window.supabase) {
            supabase = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY);
            console.log('Supabase client berhasil diinisialisasi.');
        } else {
            console.error('Library Supabase CDN (window.supabase) belum dimuat.');
        }
    } catch (error) {
        console.error('Error inisialisasi Supabase:', error.message);
    }
    return supabase;
}

export const supabasePromise = initSupabase();
export { supabase };
