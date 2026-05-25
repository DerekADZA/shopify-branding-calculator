// utils/fileStore.js
const fs = require('fs');
const path = require('path');

function readJSON(filePath, fallback = null) {
  try {
    const abs = path.resolve(filePath);
    if (!fs.existsSync(abs)) return fallback;
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (err) {
    console.error('[fileStore] read error:', err);
    return fallback;
  }
}

function writeJSON(filePath, data) {
  try {
    const abs = path.resolve(filePath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('[fileStore] write error:', err);
  }
}

module.exports = { readJSON, writeJSON };
