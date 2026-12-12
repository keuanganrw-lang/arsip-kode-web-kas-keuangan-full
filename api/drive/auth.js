const { handleAuth } = require('./googleDriveService');

module.exports = async (req, res) => {
    return handleAuth(req, res);
};
