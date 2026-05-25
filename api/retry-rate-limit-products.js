/* ========================================================================
   Retry Rate-Limited Products
   Only retries products that failed due to Shopify rate limits (429 errors)
   ======================================================================== */

import 'dotenv/config';
import fs from 'fs';
import { exec } from 'child_process';

// Parse the error log to extract rate-limited products
function parseRateLimitedProducts() {
  const errorLogPath = 'logs/sync-errors.log';
  
  if (!fs.existsSync(errorLogPath)) {
    console.log('❌ No error log found at logs/sync-errors.log');
    return [];
  }

  const logContent = fs.readFileSync(errorLogPath, 'utf8');
  const rateLimitedSkus = new Set();
  
  logContent.split('\n').forEach(line => {
    if (line.includes('"statusCode":429') || line.includes('Daily variant creation limit')) {
      try {
        const logEntry = JSON.parse(line.split('] ')[1]);
        if (logEntry.sku) {
          rateLimitedSkus.add(logEntry.sku);
        }
      } catch (err) {
        // Skip invalid entries
      }
    }
  });

  return Array.from(rateLimitedSkus);
}

function main() {
  console.log('🔄 Rate-Limited Product Retry Tool\n');
  
  const rateLimitedSkus = parseRateLimitedProducts();
  
  if (rateLimitedSkus.length === 0) {
    console.log('✅ No rate-limited products found to retry');
    return;
  }

  console.log(`📊 Found ${rateLimitedSkus.length} products that failed due to rate limits:`);
  console.log(rateLimitedSkus.slice(0, 10).join(', ') + (rateLimitedSkus.length > 10 ? '...' : ''));
  
  console.log('\n🎯 RETRY OPTIONS:');
  console.log('1. Wait until tomorrow (rate limits reset daily)');
  console.log('2. Retry during off-peak hours (2-6 AM)');
  console.log('3. Use slower rate limiting (increase delays)');
  
  console.log('\n💻 TO RETRY THESE PRODUCTS:');
  console.log('Option A - Wait for rate limit reset (recommended):');
  console.log('   node Enhanced-Product-Sync.js');
  console.log('   (The smart comparison will skip unchanged products)');
  
  console.log('\nOption B - Force retry with slower timing:');
  console.log('   RATE_LIMIT_MS=3000 node Enhanced-Product-Sync.js');
  console.log('   (3 second delays between requests)');
  
  // Generate SKU list for manual inspection
  const skuListFile = 'rate-limited-skus.txt';
  fs.writeFileSync(skuListFile, rateLimitedSkus.join('\n'));
  console.log(`\n📄 Full SKU list saved to: ${skuListFile}`);
  
  console.log('\n⏰ RATE LIMIT INFO:');
  const now = new Date();
  const hours = now.getHours();
  
  if (hours >= 2 && hours <= 6) {
    console.log('✅ Current time is off-peak - good time to retry!');
  } else {
    const nextOffPeak = new Date();
    if (hours >= 7) {
      nextOffPeak.setDate(nextOffPeak.getDate() + 1);
    }
    nextOffPeak.setHours(2, 0, 0, 0);
    console.log(`⏰ Consider retrying during off-peak: ${nextOffPeak.toLocaleString()}`);
  }
}

main();
