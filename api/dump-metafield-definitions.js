import 'dotenv/config';
import axios from 'axios';

const {
  SHOPIFY_STORE_URL,
  SHOPIFY_ADMIN_API_TOKEN,
  SHOPIFY_API_VERSION
} = process.env;

// Validate required environment variables
if (!SHOPIFY_STORE_URL || !SHOPIFY_ADMIN_API_TOKEN || !SHOPIFY_API_VERSION) {
  console.error('❌ Missing required environment variables');
  process.exit(1);
}

const SHOPIFY_BASE_URL = `${SHOPIFY_STORE_URL.replace(/\/$/, '')}/admin/api/${SHOPIFY_API_VERSION}`;

const shopifyClient = axios.create({
  baseURL: SHOPIFY_BASE_URL,
  headers: {
    'X-Shopify-Access-Token': SHOPIFY_ADMIN_API_TOKEN,
    'Content-Type': 'application/json',
    'Accept': 'application/json'
  },
  timeout: 60000
});

async function dumpMetafieldDefinitions() {
  try {
    console.log('🔍 Fetching existing metafields from products...\n');
    
    // First try to get metafield definitions (newer API)
    let definitions = [];
    try {
      const defResponse = await shopifyClient.get('/metafield_definitions.json', {
        params: {
          owner_resource: 'product',
          limit: 250
        }
      });
      definitions = defResponse.data.metafield_definitions || [];
      console.log('✅ Got metafield definitions from newer API');
    } catch (defError) {
      console.log('⚠️  Metafield definitions API not available, falling back to product metafields...');
      
      // Try multiple approaches to find products with metafields
      
      // Filter for Amrod products specifically since those are the ones with metafields
      console.log('🔍 Fetching Amrod vendor products...');
      let productsResponse;
      try {
        productsResponse = await shopifyClient.get('/products.json', {
          params: {
            vendor: 'Amrod',
            limit: 100  // Get more Amrod products
          }
        });
        console.log('✅ Got Amrod products without field filtering');
      } catch (err) {
        console.log('❌ Failed to filter by vendor, trying all products...');
        // Fallback to all products
        productsResponse = await shopifyClient.get('/products.json', {
          params: {
            limit: 100,
            fields: 'id,title,vendor,metafields'
          }
        });
      }
      
      const products = productsResponse.data.products || [];
      const metafieldSamples = new Map();
      
      console.log(`📦 Checking metafields for ${products.length} products...`);
      
      // Filter for Amrod vendor products (they should have metafields)
      const amrodProducts = products.filter(p => 
        p.vendor && p.vendor.toLowerCase() === 'amrod'
      );
      
      console.log(`🎯 Found ${amrodProducts.length} Amrod vendor products`);
      if (amrodProducts.length > 0) {
        amrodProducts.slice(0, 5).forEach(p => {
          console.log(`  • "${p.title}" (Vendor: ${p.vendor}, ID: ${p.id})`);
        });
      } else {
        console.log('🔍 No Amrod vendor products found, checking all products for vendor info...');
        products.slice(0, 10).forEach(p => {
          console.log(`  • "${p.title}" (Vendor: ${p.vendor || 'N/A'}, ID: ${p.id})`);
        });
      }
      
      // Check metafields from Amrod products first, fallback to all products
      const productsToCheck = amrodProducts.length > 0 ? amrodProducts.slice(0, 10) : products.slice(0, 10);
      for (const product of productsToCheck) {
        console.log(`\n🔍 Checking product "${product.title}" (ID: ${product.id})...`);
        
        // Check if metafields are included in the response
        if (product.metafields && Array.isArray(product.metafields)) {
          const metafields = product.metafields;
          console.log(`  Found ${metafields.length} metafields in product response`);
          
          if (metafields.length > 0) {
            // Show first few metafields for debugging
            metafields.slice(0, 3).forEach(mf => {
              console.log(`    • ${mf.namespace}.${mf.key} (${mf.type || mf.value_type})`);
            });
          }
          
          for (const metafield of metafields) {
            // Collect ALL metafields, not just amrod
            const key = `${metafield.namespace}.${metafield.key}`;
            if (!metafieldSamples.has(key)) {
              metafieldSamples.set(key, {
                namespace: metafield.namespace,
                key: metafield.key,
                type: { name: metafield.type || metafield.value_type },
                value_type: metafield.value_type,
                sample_value: metafield.value
              });
            }
          }
        } else {
          console.log(`  No metafields in product response, trying separate API call...`);
          
          // Fallback to separate API call
          try {
            const metafieldsResponse = await shopifyClient.get(`/products/${product.id}/metafields.json`);
            const metafields = metafieldsResponse.data.metafields || [];
            
            console.log(`  Found ${metafields.length} metafields via separate API call`);
            
            if (metafields.length > 0) {
              // Show first few metafields for debugging
              metafields.slice(0, 3).forEach(mf => {
                console.log(`    • ${mf.namespace}.${mf.key} (${mf.type || mf.value_type})`);
              });
            }
            
            for (const metafield of metafields) {
              // Collect ALL metafields, not just amrod
              const key = `${metafield.namespace}.${metafield.key}`;
              if (!metafieldSamples.has(key)) {
                metafieldSamples.set(key, {
                  namespace: metafield.namespace,
                  key: metafield.key,
                  type: { name: metafield.type || metafield.value_type },
                  value_type: metafield.value_type,
                  sample_value: metafield.value
                });
              }
            }
          } catch (err) {
            console.log(`  Error fetching metafields for product ${product.id}: ${err.message}`);
          }
        }
      }
      
      definitions = Array.from(metafieldSamples.values());
      console.log(`✅ Found metafields from ${products.length} products`);
    }
    
    console.log(`📋 Found ${definitions.length} total metafield definitions:\n`);
    
    // Show all namespaces first
    const namespaces = [...new Set(definitions.map(def => def.namespace))];
    console.log('📋 All available namespaces:');
    namespaces.forEach(ns => {
      const count = definitions.filter(def => def.namespace === ns).length;
      console.log(`  • ${ns} (${count} fields)`);
    });
    console.log('');
    
    // Filter amrod namespace and display
    const amrodDefinitions = definitions.filter(def => def.namespace === 'amrod');
    
    if (amrodDefinitions.length === 0) {
      console.log('❌ No metafield definitions found in "amrod" namespace');
      
      // Show other namespaces if available
      if (definitions.length > 0) {
        console.log('\n📌 Sample metafields from other namespaces:');
        definitions.slice(0, 10).forEach(def => {
          console.log(`  • ${def.namespace}.${def.key} (${def.type.name})`);
        });
      }
      return;
    }
    
    console.log(`🎯 Found ${amrodDefinitions.length} metafield definitions in "amrod" namespace:\n`);
    
    // Create mapping object for the script
    const keyTypeMapping = {};
    const existingKeyMapping = {};
    
    amrodDefinitions.forEach(def => {
      console.log(`📌 ${def.namespace}.${def.key}`);
      console.log(`   Type: ${def.type.name}`);
      if (def.name) console.log(`   Name: ${def.name}`);
      if (def.description) console.log(`   Description: ${def.description}`);
      if (def.sample_value) console.log(`   Sample: ${JSON.stringify(def.sample_value).substring(0, 100)}...`);
      console.log('');
      
      // Build mappings for script use
      keyTypeMapping[def.key] = def.type.name;
      
      // Try to guess what Amrod field this might map to
      const normalizedKey = def.key.replace(/_/g, '').toLowerCase();
      existingKeyMapping[normalizedKey] = def.key;
    });
    
    console.log('━'.repeat(80));
    console.log('📝 MAPPINGS FOR SCRIPT:\n');
    
    console.log('// Existing metafield type mapping:');
    console.log('const amrodFieldTypeMap = {');
    Object.entries(keyTypeMapping).forEach(([key, type]) => {
      const normalizedKey = key.replace(/_/g, '').toLowerCase();
      console.log(`  '${normalizedKey}': '${type}',`);
    });
    console.log('};\n');
    
    console.log('// Existing metafield key mapping:');
    console.log('const existingMetafieldKeys = {');
    Object.entries(existingKeyMapping).forEach(([normalized, shopifyKey]) => {
      console.log(`  '${normalized}': '${shopifyKey}',`);
    });
    console.log('};');
    
  } catch (error) {
    console.error('❌ Error fetching metafield definitions:', error.response?.data || error.message);
    
    if (error.response?.status === 401) {
      console.error('   Check your SHOPIFY_ADMIN_API_TOKEN');
    } else if (error.response?.status === 404) {
      console.error('   Check your SHOPIFY_STORE_URL and SHOPIFY_API_VERSION');
    }
  }
}

console.log('🚀 Starting Shopify Metafield Definition Dump\n');
dumpMetafieldDefinitions();
