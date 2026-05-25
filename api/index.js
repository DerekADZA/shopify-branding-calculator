// server/index.js (or wherever you create the express app)
require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const cron = require('node-cron');

const { initBrandingService, applyIncrementalUpdate } = require('../services/branding');
const brandingRoutes = require('../routes/brandingRoutes');

const app = express();

app.use(bodyParser.json());

// mount
app.use('/api/branding', brandingRoutes);

// error handler (if you don't already have one)
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

const PORT = process.env.PORT || 3000;

(async () => {
  await initBrandingService();
  app.listen(PORT, () => console.log('Server listening on', PORT));
})();

// ---- CRON: run updates each night at 03:30 ----
cron.schedule('30 3 * * *', async () => {
  try {
    console.log('[cron] running incremental update');
    await applyIncrementalUpdate();
    console.log('[cron] done');
  } catch (e) {
    console.error('[cron] error', e);
  }
});


