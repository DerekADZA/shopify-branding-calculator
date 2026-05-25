// Fetch existing product metafields to understand the current structure
import 'dotenv/config';
import axios from 'axios';

const shopifyClient = axios.create({
  baseURL: `${process.env.SHOPIFY_STORE_URL}/admin/api/${process.env.SHOPIFY_API_VERSION}`,
  headers: {
    'X-Shopify-Access-Token': process.env.SHOPIFY_ADMIN_API_TOKEN,
    'Content-Type': 'application/json',
  },
  timeout: 60000
});

async function fetchExistingMetafields() {
  console.log('🔍 Fetching existing products with metafields...');
  
  try {
    // First, get some products
    const productsResponse = await shopifyClient.get('/products.json?limit=5');
    const products = productsResponse.data.products || [];
    
    console.log(`✅ Found ${products.length} products to check`);
    
    const metafieldTypes = new Map();
    
    // Check each product for metafields
    for (const product of products) {
      if (product.id) {
        try {
          const metafieldsResponse = await shopifyClient.get(`/products/${product.id}/metafields.json`);
          const metafields = metafieldsResponse.data.metafields || [];
          
          console.log(`📦 Product "${product.title}" has ${metafields.length} metafields`);
          
          // Collect metafield types
          metafields.forEach(meta => {
            if (meta.namespace === 'amrod') {
              const key = `${meta.namespace}.${meta.key}`;
              if (!metafieldTypes.has(key)) {
                metafieldTypes.set(key, {
                  key: meta.key,
                  namespace: meta.namespace,
                  type: meta.type,
                  value_type: meta.value_type,
                  example_value: typeof meta.value === 'string' && meta.value.length > 100 
                    ? meta.value.substring(0, 100) + '...'
                    : meta.value
                });
              }
            }
          });
          
        } catch (err) {
          console.log(`⚠️ Could not fetch metafields for product ${product.id}`);
        }
      }
    }
    
    console.log(`\n📋 Found ${metafieldTypes.size} unique Amrod metafields:`);
    
    // Create mapping
    const fieldMapping = {};
    const mappingLines = [];
    
    Array.from(metafieldTypes.values()).sort((a, b) => a.key.localeCompare(b.key)).forEach(meta => {
      console.log(`   ${meta.key} -> ${meta.type} (value_type: ${meta.value_type})`);
      fieldMapping[meta.key] = meta.type;
      mappingLines.push(`    '${meta.key}': '${meta.type}'`);
    });
    
    // Generate the mapping code
    const mappingCode = `// Metafield type mapping based on existing Shopify products
// Generated on: ${new Date().toISOString()}

const amrodFieldTypeMap = {
${mappingLines.join(',\n')}
};

export default amrodFieldTypeMap;`;

    // Save the mapping
    await import('fs').then(fs => {
      fs.writeFileSync('metafieldMap.txt', mappingCode);
    });
    
    console.log('\n✅ Metafield mapping saved to metafieldMap.txt');
    
    // Show some example values
    console.log('\n📝 Example metafield values:');
    Array.from(metafieldTypes.values()).slice(0, 10).forEach(meta => {
      console.log(`   ${meta.key}: ${JSON.stringify(meta.example_value)}`);
    });
    
  } catch (error) {
    console.error('❌ Error:', error.response?.data || error.message);
  }
}

fetchExistingMetafields();
