const { handleCheckConnection } = require('./googleDriveService');
const { requireAdmin } = require('./authMiddleware');

module.exports = async (req, res) => {
    return requireAdmin(req, res, async () => {
        return handleCheckConnection(req, res);
    });
};
