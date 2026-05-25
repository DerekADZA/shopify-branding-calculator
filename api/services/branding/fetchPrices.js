// services/branding/fetchPrices.js
require('dotenv').config();
const fetch = (...args) => import('node-fetch').then(({default: f}) => f(...args)); // node <18

const BASE = process.env.AMROD_BASE_URL;
const TOKEN = process.env.AMROD_TOKEN;

if (!BASE || !TOKEN) {
  console.warn('[branding] Missing AMROD_BASE_URL or AMROD_TOKEN in .env');
}

async function fetchAllPrices() {
  const url = `${BASE}/`;
  return doFetch(url);
}

async function fetchUpdatedPrices() {
  const url = `${BASE}/GetUpdated`;
  return doFetch(url);
}

async function doFetch(url) {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${TOKEN}` }
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`[branding] Fetch failed ${res.status}: ${text}`);
  }
  return res.json();
}

module.exports = { fetchAllPrices, fetchUpdatedPrices };
