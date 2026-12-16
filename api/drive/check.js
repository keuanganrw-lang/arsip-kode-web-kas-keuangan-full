const { handleCheckConnection } = require('../../lib/drive/googleDriveService');
const { requireAdmin } = require('../../lib/drive/authMiddleware');
const { renderDocsHtml } = require('../../lib/docs/websiteDocs');

// GET /api/drive/check            -> cek koneksi Google Drive (admin)
// GET /api/drive/check?view=docs  -> isi menu "Dokumentasi Website" (admin).
// Digabung di sini agar tidak menambah fungsi serverless (batas 12 di Vercel Hobby).
module.exports = async (req, res) => {
    return requireAdmin(req, res, async () => {
        const url = new URL(req.url, 'http://localhost');
        if (url.searchParams.get('view') === 'docs') {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            return res.end(JSON.stringify({ html: renderDocsHtml() }));
        }
        return handleCheckConnection(req, res);
    });
};
