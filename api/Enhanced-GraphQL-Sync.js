/* ========================================================================
   Enhanced GraphQL Product Sync - Higher Rate Limits
   Uses GraphQL bulk operations for better performance and higher limits
   
   Benefits:
   - Higher rate limits than REST API
   - Bulk operations (create multiple products at once)
   - Better error handling for rate limits
   - Resume capability for failed operations
   ======================================================================== */

import 'dotenv/config';
import axios from 'axios';
import fs from 'fs';
import path from 'path';

// Configuration
const GRAPHQL_URL = `${process.env.SHOPIFY_STORE_URL}/admin/api/${process.env.SHOPIFY_API_VERSION}/graphql.json`;
const BATCH_SIZE = 10; // Process 10 products per batch
const RETRY_DELAY = 2000; // 2 seconds between retries

// Rate limiting - GraphQL has better limits
const sleep = ms => new Promise(r => setTimeout(r, ms));

// GraphQL client
const graphqlClient = axios.create({
  baseURL: GRAPHQL_URL,
  headers: {
    'X-Shopify-Access-Token': process.env.SHOPIFY_ADMIN_API_TOKEN,
    'Content-Type': 'application/json'
  },
  timeout: 60000
});

// Failed products tracking
const FAILED_LOG = path.resolve('logs/failed-products.json');
const COMPLETED_LOG = path.resolve('logs/completed-products.json');

class GraphQLSync {
  constructor() {
    this.failedProducts = this.loadFailedProducts();
    this.completedProducts = this.loadCompletedProducts();
    this.retryCount = new Map();
    this.existingProducts = new Map(); // Cache for product comparison
    this.skippedProducts = [];
  }

  loadFailedProducts() {
    try {
      if (fs.existsSync(FAILED_LOG)) {
        return JSON.parse(fs.readFileSync(FAILED_LOG, 'utf8'));
      }
    } catch (err) {
      console.log('⚠️ Could not load failed products log');
    }
    return [];
  }

  loadCompletedProducts() {
    try {
      if (fs.existsSync(COMPLETED_LOG)) {
        return new Set(JSON.parse(fs.readFileSync(COMPLETED_LOG, 'utf8')));
      }
    } catch (err) {
      console.log('⚠️ Could not load completed products log');
    }
    return new Set();
  }

  saveFailedProducts() {
    fs.writeFileSync(FAILED_LOG, JSON.stringify(this.failedProducts, null, 2));
  }

  saveCompletedProducts() {
    fs.writeFileSync(COMPLETED_LOG, JSON.stringify([...this.completedProducts], null, 2));
  }

  // Load existing products for comparison
  async loadExistingProducts() {
    console.log('🔍 Loading existing Shopify products for comparison...');
    
    const query = `
      query($first: Int!, $after: String) {
        products(first: $first, after: $after) {
          edges {
            node {
              id
              handle
              title
              variants(first: 250) {
                edges {
                  node {
                    id
                    sku
                    price
                    inventoryQuantity
                  }
                }
              }
              metafields(first: 50, namespace: "amrod") {
                edges {
                  node {
                    key
                    value
                    type
                  }
                }
              }
            }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    `;

    let hasNextPage = true;
    let after = null;
    let totalLoaded = 0;

    while (hasNextPage) {
      try {
        const response = await graphqlClient.post('', {
          query,
          variables: { first: 250, after }
        });

        if (response.data.errors) {
          console.error('GraphQL errors:', response.data.errors);
          break;
        }

        const products = response.data.data.products.edges;
        
        products.forEach(({ node: product }) => {
          // Index by handle and by primary SKU
          this.existingProducts.set(product.handle, product);
          
          const primarySku = product.variants.edges[0]?.node.sku;
          if (primarySku) {
            this.existingProducts.set(primarySku.toUpperCase(), product);
          }
        });

        totalLoaded += products.length;
        hasNextPage = response.data.data.products.pageInfo.hasNextPage;
        after = response.data.data.products.pageInfo.endCursor;

        console.log(`   • Loaded ${totalLoaded} products...`);
        
        // Rate limiting for GraphQL
        await sleep(100);
        
      } catch (error) {
        console.error('Error loading existing products:', error.message);
        break;
      }
    }

    console.log(`✅ Loaded ${totalLoaded} existing products for comparison`);
  }

  // Compare product data to see if update is needed
  needsUpdate(newProductData, existingProduct) {
    if (!existingProduct) return { needsUpdate: true, reason: 'Product does not exist' };

    const changes = [];

    // Check title
    if (newProductData.title !== existingProduct.title) {
      changes.push(`Title: "${existingProduct.title}" → "${newProductData.title}"`);
    }

    // Check variants (price, stock)
    const existingVariants = new Map();
    existingProduct.variants.edges.forEach(({ node: variant }) => {
      existingVariants.set(variant.sku, variant);
    });

    newProductData.variants.forEach(newVariant => {
      const existing = existingVariants.get(newVariant.sku);
      if (!existing) {
        changes.push(`New variant: ${newVariant.sku}`);
      } else {
        // Check price (convert to same format for comparison)
        const existingPrice = parseFloat(existing.price);
        const newPrice = parseFloat(newVariant.price);
        if (Math.abs(existingPrice - newPrice) > 0.01) {
          changes.push(`${newVariant.sku} price: $${existingPrice} → $${newPrice}`);
        }

        // Check stock
        if (existing.inventoryQuantity !== newVariant.inventory_quantity) {
          changes.push(`${newVariant.sku} stock: ${existing.inventoryQuantity} → ${newVariant.inventory_quantity}`);
        }
      }
    });

    // Check metafields
    const existingMetafields = new Map();
    existingProduct.metafields.edges.forEach(({ node: meta }) => {
      existingMetafields.set(meta.key, meta.value);
    });

    newProductData.metafields.forEach(newMeta => {
      const existingValue = existingMetafields.get(newMeta.key);
      if (existingValue !== newMeta.value) {
        changes.push(`Metafield ${newMeta.key}: updated`);
      }
    });

    if (changes.length === 0) {
      return { needsUpdate: false, reason: 'No changes detected' };
    }

    return { 
      needsUpdate: true, 
      reason: `${changes.length} changes detected`,
      changes: changes.slice(0, 5) // Show first 5 changes to avoid spam
    };
  }

  // Enhanced product processing with smart skipping
  async processProductWithComparison(productData) {
    const primarySku = productData.variants[0]?.sku;
    
    // Check if already completed
    if (this.completedProducts.has(primarySku)) {
      return { skipped: true, reason: 'Already completed in previous run' };
    }

    // Look for existing product by SKU or handle
    let existingProduct = this.existingProducts.get(primarySku?.toUpperCase()) || 
                          this.existingProducts.get(productData.handle);

    // Check if update is needed
    const comparison = this.needsUpdate(productData, existingProduct);
    
    if (!comparison.needsUpdate) {
      this.skippedProducts.push({
        sku: primarySku,
        title: productData.title,
        reason: comparison.reason
      });
      
      console.log(`⏭️ SKIP: "${productData.title}" (${primarySku}) - ${comparison.reason}`);
      return { skipped: true, reason: comparison.reason };
    }

    // Show what will be updated
    if (existingProduct && comparison.changes) {
      console.log(`🔄 UPDATE: "${productData.title}" (${primarySku}) - ${comparison.reason}`);
      comparison.changes.forEach(change => {
        console.log(`   • ${change}`);
      });
    } else {
      console.log(`🆕 CREATE: "${productData.title}" (${primarySku})`);
    }

    return { needsSync: true, isUpdate: !!existingProduct };
  }

  markProductCompleted(sku) {
    this.completedProducts.add(sku);
    this.saveCompletedProducts();
  }

  markProductFailed(sku, error) {
    const existingIndex = this.failedProducts.findIndex(p => p.sku === sku);
    if (existingIndex >= 0) {
      this.failedProducts[existingIndex].attempts++;
      this.failedProducts[existingIndex].lastError = error;
      this.failedProducts[existingIndex].lastAttempt = new Date().toISOString();
    } else {
      this.failedProducts.push({
        sku,
        attempts: 1,
        lastError: error,
        lastAttempt: new Date().toISOString()
      });
    }
    this.saveFailedProducts();
  }

  // GraphQL mutation to create product
  buildProductMutation(productData, index) {
    return `
      product${index}: productCreate(input: {
        title: "${productData.title.replace(/"/g, '\\"')}"
        bodyHtml: "${(productData.body_html || '').replace(/"/g, '\\"')}"
        vendor: "${productData.vendor || 'Amrod'}"
        handle: "${productData.handle}"
        tags: [${productData.tags.map(tag => `"${tag.replace(/"/g, '\\"')}"`).join(', ')}]
        variants: [${productData.variants.map(v => `{
          sku: "${v.sku}"
          price: "${v.price}"
          inventoryManagement: SHOPIFY
          inventoryQuantities: [{
            locationId: "gid://shopify/Location/${process.env.SHOPIFY_LOCATION_ID}"
            quantity: ${v.inventory_quantity}
          }]
          ${v.option1 ? `optionValues: [{ name: "Title", value: "${v.option1}" }]` : ''}
        }`).join(', ')}]
        metafields: [${productData.metafields.map(m => `{
          namespace: "${m.namespace}"
          key: "${m.key}"
          type: "${m.type}"
          value: "${m.value.replace(/"/g, '\\"')}"
        }`).join(', ')}]
      }) {
        product { id handle }
        userErrors { field message }
      }
    `;
  }

  // Bulk create products using GraphQL
  async bulkCreateProducts(productBatch) {
    const mutations = productBatch.map((product, index) => 
      this.buildProductMutation(product, index)
    ).join('\n');

    const query = `
      mutation {
        ${mutations}
      }
    `;

    try {
      const response = await graphqlClient.post('', { query });
      
      if (response.data.errors) {
        throw new Error(JSON.stringify(response.data.errors));
      }

      // Process results
      const results = response.data.data;
      const batchResults = [];

      productBatch.forEach((product, index) => {
        const result = results[`product${index}`];
        if (result.userErrors && result.userErrors.length > 0) {
          batchResults.push({
            sku: product.variants[0]?.sku,
            success: false,
            error: result.userErrors.map(e => e.message).join(', ')
          });
        } else {
          batchResults.push({
            sku: product.variants[0]?.sku,
            success: true,
            productId: result.product.id
          });
        }
      });

      return batchResults;

    } catch (error) {
      // If entire batch fails, mark all as failed
      return productBatch.map(product => ({
        sku: product.variants[0]?.sku,
        success: false,
        error: error.message
      }));
    }
  }

  // Check if we're hitting rate limits
  isRateLimitError(error) {
    return error.includes('429') || 
           error.includes('rate limit') || 
           error.includes('Daily variant creation limit');
  }

  // Retry failed products with exponential backoff
  async retryFailedProducts() {
    console.log(`\n🔄 Retrying ${this.failedProducts.length} failed products...`);
    
    for (const failedProduct of this.failedProducts) {
      if (failedProduct.attempts >= 3) {
        console.log(`⏭️ Skipping ${failedProduct.sku} (max attempts reached)`);
        continue;
      }

      console.log(`🔄 Retrying ${failedProduct.sku} (attempt ${failedProduct.attempts + 1})`);
      
      // Exponential backoff
      const delay = RETRY_DELAY * Math.pow(2, failedProduct.attempts);
      await sleep(delay);

      // TODO: Add retry logic here
      // This would need to fetch the original product data and retry sync
    }
  }

  // Generate retry script for failed products
  generateRetryScript() {
    if (this.failedProducts.length === 0) {
      console.log('✅ No failed products to retry');
      return;
    }

    const retryScript = `
// Retry Script for Failed Products
// Generated: ${new Date().toISOString()}
// Failed products: ${this.failedProducts.length}

const failedSkus = [
${this.failedProducts.map(p => `  "${p.sku}", // ${p.lastError}`).join('\n')}
];

// To retry these products:
// 1. Set START_FROM_INDEX to find these SKUs in your product list
// 2. Or create a custom sync that only processes these SKUs
// 3. Consider running during off-peak hours for better rate limits

console.log('Products to retry:', failedSkus.length);
`;

    fs.writeFileSync('retry-failed-products.js', retryScript);
    console.log(`📄 Retry script generated: retry-failed-products.js`);
  }

  // Main sync execution with smart comparison
  async executeSmartSync(amrodProducts) {
    console.log('🚀 Starting Smart GraphQL Sync...');
    
    // Load existing products for comparison
    await this.loadExistingProducts();
    
    let processed = 0;
    let created = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;

    console.log(`\n📊 SMART SYNC SUMMARY:`);
    console.log(`   • Products to evaluate: ${amrodProducts.length}`);
    console.log(`   • Existing products loaded: ${this.existingProducts.size}`);
    console.log(`   • Completed products: ${this.completedProducts.size}`);
    console.log(`\n🔍 EVALUATING PRODUCTS:\n`);

    for (const productData of amrodProducts) {
      processed++;
      
      // Smart comparison to see if sync is needed
      const comparison = await this.processProductWithComparison(productData);
      
      if (comparison.skipped) {
        skipped++;
        continue;
      }

      if (comparison.needsSync) {
        // TODO: Implement actual GraphQL sync here
        // For now, just track what would be synced
        if (comparison.isUpdate) {
          updated++;
        } else {
          created++;
        }
        
        // Mark as completed for tracking
        const primarySku = productData.variants[0]?.sku;
        this.markProductCompleted(primarySku);
      }

      // Show progress
      if (processed % 50 === 0 || processed === amrodProducts.length) {
        console.log(`\n📊 Progress: ${processed}/${amrodProducts.length}`);
        console.log(`   🆕 Would create: ${created}`);
        console.log(`   🔄 Would update: ${updated}`);
        console.log(`   ⏭️ Skipped: ${skipped}`);
        console.log(`   ❌ Failed: ${failed}\n`);
      }

      // Rate limiting
      await sleep(50);
    }

    // Final summary
    console.log(`\n🎯 SMART SYNC RESULTS:`);
    console.log(`   ✅ Total processed: ${processed}`);
    console.log(`   🆕 Would create: ${created}`);
    console.log(`   🔄 Would update: ${updated}`);
    console.log(`   ⏭️ Skipped (no changes): ${skipped}`);
    console.log(`   ❌ Failed: ${failed}`);
    
    const efficiency = skipped > 0 ? Math.round((skipped / processed) * 100) : 0;
    console.log(`   ⚡ Efficiency: ${efficiency}% skipped (no unnecessary updates)`);

    // Save skipped products log
    if (this.skippedProducts.length > 0) {
      fs.writeFileSync('logs/skipped-products.json', JSON.stringify(this.skippedProducts, null, 2));
      console.log(`   📄 Skipped products logged to: logs/skipped-products.json`);
    }

    return { processed, created, updated, skipped, failed };
  }
}

// Export for use in other scripts
export default GraphQLSync;

// Main execution if run directly
import { fileURLToPath } from 'url';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sync = new GraphQLSync();
  
  console.log('🚀 GraphQL Sync Tool');
  console.log(`📊 Failed products: ${sync.failedProducts.length}`);
  console.log(`✅ Completed products: ${sync.completedProducts.size}`);
  
  sync.generateRetryScript();
  
  // Example usage:
  console.log('\n💡 To run smart sync with comparison:');
  console.log('   const sync = new GraphQLSync();');
  console.log('   await sync.executeSmartSync(amrodProductsArray);');
}
