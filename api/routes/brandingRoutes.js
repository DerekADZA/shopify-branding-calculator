// routes/brandingRoutes.js
const express = require('express');
const ctrl = require('../controllers/brandingController');

const router = express.Router();

router.get('/health', ctrl.health);
router.get('/prices', ctrl.getPrices);
router.get('/prices/:code', ctrl.getPrices);
router.post('/quote', ctrl.quote);

// admin/maintenance endpoints (protect later with key or IP check)
router.post('/reload', ctrl.reloadAll);
router.post('/updates', ctrl.applyUpdates);

module.exports = router;
