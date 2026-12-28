const http = require('http');
const fs = require('fs');
const path = require('path');
const apiDrive = require('./api/drive/index');

// Load .env.local manually if it exists
const ENV_LOCAL_PATH = path.join(__dirname, '.env.local');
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

const PORT = process.env.PORT || 3000;

const server = http.createServer(async (req, res) => {
    if (req.url.startsWith('/api/drive/auth')) {
        const apiAuth = require('./api/drive/auth');
        return await apiAuth(req, res);
    } else if (req.url.startsWith('/api/drive/callback')) {
        const apiCallback = require('./api/drive/callback');
        return await apiCallback(req, res);
    } else if (req.url.startsWith('/api/drive/check')) {
        const apiCheck = require('./api/drive/check');
        return await apiCheck(req, res);
    } else if (req.url.startsWith('/api/drive/nota')) {
        try {
            return await require('./api/drive/nota')(req, res);
        } catch (err) {
            console.error('Error handling /api/drive/nota:', err.message);
            if (!res.headersSent) {
                res.statusCode = 500;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ error: 'Internal Server Error' }));
            }
            return;
        }
    } else if (req.url.startsWith('/api/drive/report')) {
        try {
            return await require('./api/drive/report')(req, res);
        } catch (err) {
            console.error('Error handling /api/drive/report:', err.message);
            if (!res.headersSent) {
                res.statusCode = 500;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ error: 'Internal Server Error' }));
            }
            return;
        }
    } else if (req.url.startsWith('/api/config')) {
        const apiConfig = require('./api/config');
        return await apiConfig(req, res);
    } else if (req.url.startsWith('/api/drive')) {
        try {
            return await apiDrive(req, res);
        } catch (err) {
            console.error('Error handling /api/drive:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Internal Server Error', message: err.message }));
            return;
        }
    }

    // Static file serving for local testing
    let filePath = path.join(__dirname, 'public', req.url === '/' ? 'index.html' : req.url);
    const extname = path.extname(filePath);
    let contentType = 'text/html';
    switch (extname) {
        case '.js': contentType = 'text/javascript'; break;
        case '.css': contentType = 'text/css'; break;
        case '.json': contentType = 'application/json'; break;
        case '.png': contentType = 'image/png'; break;
        case '.jpg': contentType = 'image/jpg'; break;
    }

    fs.readFile(filePath, (err, content) => {
        if (err) {
            if (err.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('<h1>404 Not Found</h1>', 'utf-8');
            } else {
                res.writeHead(500);
                res.end('Server Error: ' + err.code);
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Local dev server running at http://localhost:${PORT}`);
    console.log(`Network access: http://192.168.100.93:${PORT}`);
});
