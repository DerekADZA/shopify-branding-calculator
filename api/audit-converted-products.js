/* ========================================================================
   Audit Converted Products - Check for Over-Aggressive Conversions
   Finds products that may have been incorrectly converted to simple products
   ======================================================================== */

import 'dotenv/config';
import axios from 'axios';

const shopifyGraphQLClient = axios.create({
  baseURL: `${process.env.SHOPIFY_STORE_URL}/admin/api/2024-04`,
  headers: {
    'X-Shopify-Access-Token': process.env.SHOPIFY_ADMIN_API_TOKEN,
    'Content-Type': 'application/json'
  },
  timeout: 60000
});

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Patterns that suggest a product SHOULD have variants
const VARIANT_INDICATORS = {
  // SKU patterns that suggest variants
  skuPatterns: [
    /-BL-/i,    // -BL- (Black)
    /-R-/i,     // -R- (Red) 
    /-G-/i,     // -G- (Green)
    /-BU-/i,    // -BU- (Blue)
    /-W-/i,     // -W- (White)
    /-S$/i,     // -S (Small)
    /-M$/i,     // -M (Medium) 
    /-L$/i,     // -L (Large)
    /-XL$/i,    // -XL (Extra Large)
    /-\d+GB/i,  // -8GB, -16GB, etc.
    /-\d+ML/i,  // -500ML, -750ML, etc.
  ],
  
  // Title patterns that suggest variants
  titlePatterns: [
    /\b(black|white|red|blue|green|yellow|orange|purple|pink|brown|grey|gray)\b/i,
    /\b(small|medium|large|xl|xxl|xs)\b/i,
    /\b(\d+gb|\d+mb|\d+ml|\d+cm|\d+mm|\d+inch)\b/i,
    /\b(cotton|polyester|leather|metal|plastic|wood|bamboo)\b/i
  ]
};

async function findSuspiciousConversions() {
  console.log('🔍 Scanning for products that may have been incorrectly converted...\n');
  
  let suspiciousProducts = [];
  let hasNextPage = true;
  let cursor = null;
  let totalScanned = 0;
  
  const query = `
    query GetSimpleProducts($first: Int!, $after: String) {
      products(first: $first, after: $after) {
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            id
            title
            handle
            vendor
            options {
              id
              name
              values
            }
            variants(first: 5) {
              edges {
                node {
                  id
                  title
                  sku
                  price
                }
              }
            }
            variantsCount {
              count
            }
          }
        }
      }
    }
  `;
  
  while (hasNextPage) {
    try {
      const response = await shopifyGraphQLClient.post('/graphql.json', {
        query,
        variables: { first: 50, after: cursor }
      });
      
      const products = response.data.data.products.edges;
      totalScanned += products.length;
      
      for (const { node: product } of products) {
        // Only check products with exactly 1 variant and no options (converted products)
        if (product.variantsCount.count === 1 && product.options.length === 0) {
          const variant = product.variants.edges[0]?.node;
          if (!variant) continue;
          
          let suspicionReasons = [];
          
          // Check SKU patterns
          VARIANT_INDICATORS.skuPatterns.forEach(pattern => {
            if (pattern.test(variant.sku)) {
              suspicionReasons.push(`SKU contains variant indicator: ${variant.sku}`);
            }
          });
          
          // Check title patterns  
          VARIANT_INDICATORS.titlePatterns.forEach(pattern => {
            if (pattern.test(product.title)) {
              suspicionReasons.push(`Title contains variant indicator: "${product.title}"`);
            }
          });
          
          // Check for Amrod products (they often have variants)
          if (product.vendor === 'Amrod' && suspicionReasons.length > 0) {
            suspicionReasons.push('Amrod product - typically has color/size variants');
          }
          
          if (suspicionReasons.length > 0) {
            suspiciousProducts.push({
              id: product.id.replace('gid://shopify/Product/', ''),
              title: product.title,
              handle: product.handle,
              vendor: product.vendor,
              sku: variant.sku,
              price: variant.price,
              reasons: suspicionReasons
            });
          }
        }
      }
      
      hasNextPage = response.data.data.products.pageInfo.hasNextPage;
      cursor = response.data.data.products.pageInfo.endCursor;
      
      console.log(`Scanned ${totalScanned} products...`);
      await sleep(200);
      
    } catch (err) {
      console.error('Error scanning:', err.response?.data || err.message);
      break;
    }
  }
  
  return suspiciousProducts;
}

async function main() {
  console.log('🕵️ CONVERSION AUDIT TOOL');
  console.log('Looking for products that may have been incorrectly converted to simple products\n');
  
  const suspicious = await findSuspiciousConversions();
  
  console.log(`\n📊 AUDIT RESULTS:`);
  console.log(`   Found ${suspicious.length} potentially incorrect conversions\n`);
  
  if (suspicious.length === 0) {
    console.log('✅ No suspicious conversions found!');
    return;
  }
  
  // Group by vendor
  const byVendor = new Map();
  suspicious.forEach(product => {
    const vendor = product.vendor || 'No Vendor';
    if (!byVendor.has(vendor)) byVendor.set(vendor, []);
    byVendor.get(vendor).push(product);
  });
  
  console.log('📈 BREAKDOWN BY VENDOR:');
  for (const [vendor, products] of byVendor) {
    console.log(`   ${vendor}: ${products.length} products`);
  }
  
  console.log('\n🚨 SUSPICIOUS PRODUCTS (first 20):');
  suspicious.slice(0, 20).forEach((product, i) => {
    console.log(`\n${i + 1}. "${product.title}"`);
    console.log(`   SKU: ${product.sku}`);
    console.log(`   Vendor: ${product.vendor}`);
    console.log(`   Reasons:`);
    product.reasons.forEach(reason => {
      console.log(`     • ${reason}`);
    });
  });
  
  if (suspicious.length > 20) {
    console.log(`\n   ... and ${suspicious.length - 20} more suspicious products`);
  }
  
  // Save full report
  const reportFile = 'suspicious-conversions-report.json';
  const fs = await import('fs');
  fs.writeFileSync(reportFile, JSON.stringify(suspicious, null, 2));
  
  console.log(`\n📄 Full report saved to: ${reportFile}`);
  console.log('\n💡 RECOMMENDATIONS:');
  console.log('   1. Review the suspicious products manually');
  console.log('   2. Consider restoring variant structure for legitimate cases');
  console.log('   3. Re-run product sync to fix any data issues');
  console.log('   4. Create safeguards before running conversion scripts again');
}

main().catch(console.error);
