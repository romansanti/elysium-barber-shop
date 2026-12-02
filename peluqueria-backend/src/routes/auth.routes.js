const express = require('express');
const router = express.Router();
const { login, getSession } = require('../controllers/auth.controller');
const { verifyToken } = require('../middlewares/auth.middleware');

router.post('/login', login);
router.get('/session', verifyToken, getSession);

module.exports = router;