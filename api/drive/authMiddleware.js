const fs = require('fs');
const path = require('path');

// Load .env.local manually if it exists
const ENV_LOCAL_PATH = path.join(__dirname, '../../.env.local');
if (fs.existsSync(ENV_LOCAL_PATH)) {
    const envFileContent = fs.readFileSync(ENV_LOCAL_PATH, 'utf8');
    envFileContent.split(/\r?\n/).forEach(line => {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#')) {
            const eqIndex = trimmed.indexOf('=');
            if (eqIndex !== -1) {
                const key = trimmed.substring(0, eqIndex).trim();
                let val = trimmed.substring(eqIndex + 1).trim();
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

const { createClient } = require('@supabase/supabase-js');

function getSupabaseClient(accessToken) {
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
        throw new Error('Supabase URL or Anon Key is missing in environment variables.');
    }
    const options = {
        auth: { persistSession: false, autoRefreshToken: false }
    };
    if (accessToken) {
        options.global = {
            headers: {
                Authorization: `Bearer ${accessToken}`
            }
        };
    }
    return createClient(supabaseUrl, supabaseAnonKey, options);
}

async function requireAdmin(req, res, next) {
    let user, role;
    try {
        const authHeader = req.headers['authorization'] || req.headers['Authorization'];
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify({ error: 'Unauthorized: No token provided' }));
        }

        const token = authHeader.split(' ')[1];
        const supabase = getSupabaseClient(token);

        const { data: { user: authUser }, error: userError } = await supabase.auth.getUser(token);
        if (userError || !authUser) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify({ error: 'Unauthorized: Invalid token' }));
        }

        const { data: profile, error: profileError } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', authUser.id)
            .single();

        if (profileError || !profile || profile.role !== 'admin') {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify({ error: 'Forbidden: Admin role required' }));
        }

        user = authUser;
        role = profile.role;
    } catch (err) {
        console.error('AuthMiddleware Error:', err.name, err.message);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ error: 'Internal Server Error during authentication' }));
    }

    req.user = user;
    req.userRole = role;
    return next();
}

module.exports = {
    requireAdmin,
    getSupabaseClient
};
