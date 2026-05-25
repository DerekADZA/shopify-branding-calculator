// services/branding/index.js
const {
  loadCacheFromDisk,
  ensureCache,
  forceReload,
  applyIncrementalUpdate,
  getAllCached,
  findByCode
} = require('./priceCache');

const { calcQuote } = require('./quoteCalc');

async function initBrandingService() {
  loadCacheFromDisk();
  await ensureCache();
}

module.exports = {
  initBrandingService,
  ensureCache,
  forceReload,
  applyIncrementalUpdate,
  getAllCached,
  findByCode,
  calcQuote
};
