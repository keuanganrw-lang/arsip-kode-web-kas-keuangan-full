const { handleCallback } = require('./googleDriveService');

module.exports = async (req, res) => {
    return handleCallback(req, res);
};
