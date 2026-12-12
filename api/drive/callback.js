const { handleCallback } = require('../../lib/drive/googleDriveService');

module.exports = async (req, res) => {
    return handleCallback(req, res);
};
