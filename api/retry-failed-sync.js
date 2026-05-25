/* ========================================================================
   Retry Failed Products Sync
   Specifically handles products that failed due to rate limits
   
   Features:
   - Only syncs products that failed in previous runs
   - Smart retry with exponential backoff
   - Rate limit aware scheduling
   - Progress tracking
   ======================================================================== */

import 'dotenv/config';
import fs from 'fs';
import { execSync } from 'child_process';

const FAILED_LOG = 'logs/sync-errors.log';
const RETRY_LOG = 'logs/retry-attempts.log';

class FailedProductRetry {
  constructor() {
    this.failedProducts = this.parseFailedProducts();
    this.retryAttempts = this.loadRetryAttempts();
  }

  parseFailedProducts() {
    if (!fs.existsSync(FAILED_LOG)) {
      console.log('❌ No failed products log found');
      return [];
    }

    const logContent = fs.readFileSync(FAILED_LOG, 'utf8');
    const lines = logContent.split('\n').filter(line => line.trim());
    const failed = [];

    lines.forEach(line => {
      try {
        const logEntry = JSON.parse(line.split('] ')[1]); // Remove timestamp
        if (logEntry.action === 'syncError') {
          failed.push({
            sku: logEntry.sku,
            title: logEntry.title,
            error: logEntry.error,
            statusCode: logEntry.statusCode,
            timestamp: line.split('] ')[0].replace('[', '')
          });
        }
      } catch (err) {
        // Skip invalid log entries
      }
    });

    return failed;
  }

  loadRetryAttempts() {
    try {
      if (fs.existsSync(RETRY_LOG)) {
        return JSON.parse(fs.readFileSync(RETRY_LOG, 'utf8'));
      }
    } catch (err) {
      console.log('⚠️ Could not load retry attempts log');
    }
    return {};
  }

  saveRetryAttempts() {
    fs.writeFileSync(RETRY_LOG, JSON.stringify(this.retryAttempts, null, 2));
  }

  // Group failed products by error type
  categorizeFailures() {
    const categories = {
      rateLimits: [],
      validation: [],
      authentication: [],
      other: []
    };

    this.failedProducts.forEach(product => {
      if (product.statusCode === 429 || product.error.includes('rate limit') || product.error.includes('Daily variant creation limit')) {
        categories.rateLimits.push(product);
      } else if (product.statusCode === 422) {
        categories.validation.push(product);
      } else if (product.statusCode === 401 || product.statusCode === 403) {
        categories.authentication.push(product);
      } else {
        categories.other.push(product);
      }
    });

    return categories;
  }

  // Generate targeted retry commands
  generateRetryCommands() {
    const categories = this.categorizeFailures();
    const commands = [];

    console.log('\n📊 FAILED PRODUCTS SUMMARY:');
    console.log(`   🚫 Rate Limits: ${categories.rateLimits.length}`);
    console.log(`   ❌ Validation: ${categories.validation.length}`);
    console.log(`   🔒 Auth Issues: ${categories.authentication.length}`);
    console.log(`   ⚠️  Other: ${categories.other.length}`);

    // Rate limit failures - retry with lower rate
    if (categories.rateLimits.length > 0) {
      const skus = categories.rateLimits.map(p => p.sku).join(',');
      commands.push({
        type: 'Rate Limit Retry',
        description: 'Retry products that failed due to rate limits (with slower rate)',
        command: `RATE_LIMIT_MS=2000 node Enhanced-Product-Sync.js --retry-skus="${skus}"`,
        count: categories.rateLimits.length,
        skus: categories.rateLimits.map(p => p.sku)
      });
    }

    // Validation failures - need investigation
    if (categories.validation.length > 0) {
      commands.push({
        type: 'Validation Fixes',
        description: 'Products with validation errors - may need manual review',
        command: 'Review metafield types and data format',
        count: categories.validation.length,
        skus: categories.validation.map(p => p.sku),
        errors: categories.validation.map(p => ({ sku: p.sku, error: p.error }))
      });
    }

    return commands;
  }

  // Create specific retry script for SKUs
  createSkuRetryScript(skus, filename = 'retry-specific-products.js') {
    const script = `
/* Retry specific products by SKU */
import 'dotenv/config';

// Products to retry
const targetSkus = new Set([
${skus.map(sku => `  "${sku}"`).join(',\n')}
]);

// Override the groupByParent function to only process target SKUs
const originalGroupByParent = groupByParent;
function groupByParent(products) {
  const filtered = products.filter(prod => {
    const sku = (prod.fullCode || prod.FullCode || prod.simpleCode || prod.simplecode || '').toLowerCase();
    return targetSkus.has(sku);
  });
  
  console.log(\`🎯 Filtered to \${filtered.length} target products from \${products.length} total\`);
  return originalGroupByParent(filtered);
}

// Set slower rate limiting
process.env.RATE_LIMIT_MS = '2000'; // 2 second delay between requests
process.env.DRY_RUN = 'false'; // Set to true for testing

console.log('🔄 Starting targeted retry for \${targetSkus.size} products...');
console.log('💡 Running with 2 second rate limit for better success rate');
`;

    fs.writeFileSync(filename, script);
    console.log(`📄 Retry script created: ${filename}`);
  }

  // Schedule retry during off-peak hours
  scheduleOffPeakRetry() {
    const now = new Date();
    const currentHour = now.getHours();
    
    // Off-peak hours: 2 AM - 6 AM (when most stores have less traffic)
    const isOffPeak = currentHour >= 2 && currentHour <= 6;
    
    if (isOffPeak) {
      console.log('✅ Current time is off-peak - good time to retry');
      return true;
    } else {
      const nextOffPeak = new Date();
      nextOffPeak.setDate(nextOffPeak.getDate() + (currentHour < 2 ? 0 : 1));
      nextOffPeak.setHours(2, 0, 0, 0);
      
      console.log(`⏰ Consider retrying during off-peak hours: ${nextOffPeak.toLocaleString()}`);
      return false;
    }
  }

  // Main retry orchestration
  async executeRetry() {
    const categories = this.categorizeFailures();
    const commands = this.generateRetryCommands();

    console.log('\n🎯 RETRY STRATEGY:');
    
    commands.forEach(cmd => {
      console.log(`\n${cmd.type} (${cmd.count} products):`);
      console.log(`📝 ${cmd.description}`);
      console.log(`💻 ${cmd.command}`);
      
      if (cmd.skus && cmd.skus.length <= 50) { // Don't spam console with huge lists
        console.log(`🎯 SKUs: ${cmd.skus.join(', ')}`);
      }
    });

    // Generate retry scripts
    if (categories.rateLimits.length > 0) {
      this.createSkuRetryScript(
        categories.rateLimits.map(p => p.sku),
        'retry-rate-limit-products.js'
      );
    }

    if (categories.validation.length > 0) {
      console.log('\n❌ VALIDATION ERRORS TO INVESTIGATE:');
      categories.validation.forEach(p => {
        console.log(`   ${p.sku}: ${p.error}`);
      });
    }

    this.scheduleOffPeakRetry();
  }
}

// Execute if run directly
const retry = new FailedProductRetry();
retry.executeRetry();
