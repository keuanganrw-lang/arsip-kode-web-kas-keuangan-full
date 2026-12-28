const { handleAuth, handleCallback, handleCheckConnection } = require('../../lib/drive/googleDriveService');
const { requireAdmin } = require('../../lib/drive/authMiddleware');

module.exports = async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = url.pathname;

    if (pathname.endsWith('/auth')) {
        return handleAuth(req, res);
    } else if (pathname.endsWith('/callback')) {
        return handleCallback(req, res);
    } else if (pathname.endsWith('/nota')) {
        return require('./nota')(req, res);
    } else if (pathname.endsWith('/report')) {
        return require('./report')(req, res);
    } else if (pathname.endsWith('/check')) {
        return requireAdmin(req, res, async () => {
            return handleCheckConnection(req, res);
        });
    } else {
        res.setHeader('Content-Type', 'application/json');
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'Endpoint Google Drive tidak ditemukan.' }));
    }
};
