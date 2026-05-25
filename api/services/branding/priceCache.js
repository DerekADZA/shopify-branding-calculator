// services/branding/priceCache.js
const path = require('path');
const { readJSON, writeJSON } = require('../../utils/fileStore'); // fixed
const { fetchAllPrices, fetchUpdatedPrices } = require('./fetchPrices');

// write cache to public/cache at project root
const PROJECT_ROOT = path.resolve(__dirname, '../../');
const CACHE_FILE = path.join(PROJECT_ROOT, 'public', 'cache', 'brandingPrices.json');

const TTL = parseInt(process.env.BRANDING_TTL_MS || '86400000', 10);

let _cache = { updatedAt: 0, data: [] };

function loadCacheFromDisk() {
  const data = readJSON(CACHE_FILE, null);
  if (data && Array.isArray(data.data)) {
    _cache = data;
  }
}

function saveCacheToDisk() {
  writeJSON(CACHE_FILE, _cache);
}

function isExpired() {
  return Date.now() - _cache.updatedAt > TTL;
}

async function ensureCache() {
  if (!_cache.data.length || isExpired()) {
    await forceReload(); // get all
  }
}

async function forceReload() {
  const all = await fetchAllPrices();
  _cache = { updatedAt: Date.now(), data: all };
  saveCacheToDisk();
  return _cache.data;
}

async function applyIncrementalUpdate() {
  const updates = await fetchUpdatedPrices();
  if (!updates || !Array.isArray(updates)) return;

  const map = new Map(_cache.data.map(r => [r.brandingCode, r]));
  updates.forEach(u => {
    if (u.ActionType === 2) map.delete(u.brandingCode);
    else map.set(u.brandingCode, u);
  });

  _cache.data = Array.from(map.values()); // fixed
  _cache.updatedAt = Date.now();
  saveCacheToDisk();
}

function getAllCached() { return _cache.data; }
function findByCode(code) { return _cache.data.find(r => r.brandingCode === code); }

module.exports = {
  loadCacheFromDisk,
  saveCacheToDisk,
  ensureCache,
  forceReload,
  applyIncrementalUpdate,
  getAllCached,
  findByCode
};
