const express = require('express');
const router = express.Router();
const { login, getSession, changePassword } = require('../controllers/auth.controller');
const { verifyToken } = require('../middlewares/auth.middleware');

router.post('/login', login);
router.get('/session', verifyToken, getSession);
router.put('/change-password', verifyToken, changePassword);

module.exports = router;