const { handleCheckConnection } = require('../../lib/drive/googleDriveService');
const { requireAdmin } = require('../../lib/drive/authMiddleware');

module.exports = async (req, res) => {
    return requireAdmin(req, res, async () => {
        return handleCheckConnection(req, res);
    });
};
