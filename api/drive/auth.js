const { handleAuth } = require('../../lib/drive/googleDriveService');

module.exports = async (req, res) => {
    return handleAuth(req, res);
};
