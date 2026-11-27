const express = require('express');
const router = express.Router();

const callController = require('../controllers/callController.js');
const authMiddleware = require('../middleware/AuthMiddleware.js');

router.post('/call/make-call', authMiddleware, callController.makeCall);
router.post('/call/hangup-call', authMiddleware, callController.hangupCall);

// These endpoints are not enabled for public use yet.
router.post('/call-status', authMiddleware, callController.callStatus);
router.post('/voice', authMiddleware, callController.voice);

module.exports = router;
