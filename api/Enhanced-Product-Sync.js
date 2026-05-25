/* ========================================================================
   Enhanced Product Sync v2.0 - Production Ready
   Comprehensive Amrod to Shopify product synchronization
   
   Features from index.js:
   - Thorough product grouping by parent code
   - Comprehensive image collection
   - Complete variant handling with options
   - Price and stock mapping with markups
   - Proper Shopify product creation/updates
   
   Enhanced features from sync.js:
   - Live console logging with progress tracking
   - Advanced error handling and logging to files
   - GraphQL integration for better performance
   - Option order detection and correction
   - Metafield management
   - Inventory level updates
   - Dry run mode for testing
   
   Copyright © WeBrandStuff. All rights reserved.
   ======================================================================== */

import 'dotenv/config';
import axios from 'axios';
import fs from 'fs';
import path from 'path';

// ========================================================================
// Configuration & Environment Validation
// ========================================================================

const {
  SHOPIFY_STORE_URL,
  SHOPIFY_ADMIN_API_TOKEN,
  SHOPIFY_API_VERSION,
  AMROD_EMAIL,
  AMROD_PASSWORD,
  AMROD_CUSTOMER_CODE,
  SHOPIFY_LOCATION_ID,
  PRICE_MARKUP,
  DRY_RUN,
  START_FROM_INDEX
} = process.env;

// Validate required environment variables
const requiredVars = {
  SHOPIFY_STORE_URL,
  SHOPIFY_ADMIN_API_TOKEN,
  SHOPIFY_API_VERSION,
  AMROD_EMAIL,
  AMROD_PASSWORD,
  AMROD_CUSTOMER_CODE,
  SHOPIFY_LOCATION_ID
};

for (const [key, value] of Object.entries(requiredVars)) {
  if (!value) {
    console.error(`❌ Missing ${key} in .env`);
    process.exit(1);
  }
}

// Configuration constants
const AMROD_AUTH_URL = 'https://identity.amrod.co.za/VendorLogin';
const AMROD_BASE_URL = 'https://vendorapi.amrod.co.za/api/v1';
const SHOPIFY_BASE_URL = `${SHOPIFY_STORE_URL.replace(/\/$/, '')}/admin/api/${SHOPIFY_API_VERSION}`;
const MARKUP = parseFloat(PRICE_MARKUP) || 1.43;
const IS_DRY_RUN = DRY_RUN === 'true';
const START_IDX = parseInt(START_FROM_INDEX) || 1;

// Logging setup
const LOG_DIR = path.resolve('logs');
const ACTION_LOG = path.join(LOG_DIR, 'sync-actions.log');
const ERROR_LOG = path.join(LOG_DIR, 'sync-errors.log');

if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

// ========================================================================
// Utility Functions
// ========================================================================

// Sleep helper for rate limiting
const sleep = ms => new Promise(r => setTimeout(r, ms));
sleep.ms = 500;

// Text processing utilities
function slugify(text) {
  return String(text || '').toLowerCase().trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w-]+/g, '')
    .replace(/-+/g, '-');
}

function extractSku(item) {
  return (
    item.fullCode || item.FullCode ||
    item.simpleCode || item.simplecode ||
    ''
  ).toLowerCase();
}

// Enhanced image collection with recursion protection
function collectImageURLs(obj, set, visited = new Set()) {
  if (!obj || typeof obj !== 'object' || visited.has(obj)) return;
  visited.add(obj);
  
  for (const val of Object.values(obj)) {
    if (
      typeof val === 'string' &&
      val.includes('http') &&
      val.match(/\.(jpg|jpeg|png|webp)(\?.*)?$/i) &&
      !val.includes('_default_upload_bucket')
    ) {
      set.add(encodeURI(val.replace(/\u00A0/g, ' ')));
    } else if (typeof val === 'object') {
      collectImageURLs(val, set, visited);
    }
  }
}

// Price calculation with markup
function calculatePrice(cost) {
  if (!cost || cost <= 0) return 0;
  const markedUp = cost * MARKUP;
  return Number(markedUp.toFixed(2));
}

// ========================================================================
// Logging System
// ========================================================================

const logAction = entry => {
  fs.appendFileSync(ACTION_LOG, `[${new Date().toISOString()}] ${JSON.stringify(entry)}\n`);
};

const logError = entry => {
  fs.appendFileSync(ERROR_LOG, `[${new Date().toISOString()}] ${JSON.stringify(entry)}\n`);
};

// Live console logging helpers
const logLive = {
  skip: (reason, title, sku) => {
    console.log(`⏭️  SKIP: ${reason} - "${title}" (SKU: ${sku || 'N/A'})`);
  },
  create: (title, sku, variantCount, metafieldCount) => {
    console.log(`🆕 CREATE: "${title}" (SKU: ${sku || 'N/A'}) - ${variantCount} variants, ${metafieldCount || 0} metafields`);
  },
  update: (title, sku, matchMethod, variantCount, metafieldCount, optionSwap = false) => {
    const swapText = optionSwap ? ' [OPTIONS SWAPPED]' : '';
    console.log(`🔄 UPDATE: "${title}" (SKU: ${sku || 'N/A'}) via ${matchMethod} - ${variantCount} variants, ${metafieldCount || 0} metafields${swapText}`);
  },
  updateDetails: (changes) => {
    if (changes.length === 0) return;
    console.log(`   📝 Changes that would be made:`);
    changes.forEach(change => {
      console.log(`      • ${change}`);
    });
  },
  variantDetails: (variants, existingVariants = []) => {
    if (variants.length === 0) return;
    console.log(`   🔧 Variant Details:`);
    variants.forEach((variant, idx) => {
      const existing = existingVariants.find(v => v.sku === variant.sku);
      if (existing) {
        const priceChange = existing.price !== variant.price ? `$${existing.price} → $${variant.price}` : `$${variant.price}`;
        const stockChange = existing.inventory_quantity !== variant.inventory_quantity ? 
          `${existing.inventory_quantity} → ${variant.inventory_quantity}` : `${variant.inventory_quantity}`;
        console.log(`      ${idx + 1}. ${variant.sku} (${variant.option1}${variant.option2 ? '/' + variant.option2 : ''}) - Price: ${priceChange}, Stock: ${stockChange}`);
      } else {
        console.log(`      ${idx + 1}. ${variant.sku} (${variant.option1}${variant.option2 ? '/' + variant.option2 : ''}) - Price: $${variant.price}, Stock: ${variant.inventory_quantity} [NEW]`);
      }
    });
  },
  metafieldDetails: (metafields) => {
    if (metafields.length === 0) return;
    console.log(`   📋 Metafields (${metafields.length}):`);
    metafields.slice(0, 5).forEach(meta => {
      const value = meta.value.length > 50 ? meta.value.substring(0, 50) + '...' : meta.value;
      console.log(`      • ${meta.key}: ${value}`);
    });
    if (metafields.length > 5) {
      console.log(`      • ... and ${metafields.length - 5} more metafields`);
    }
  },
  imageDetails: (images) => {
    if (images.length === 0) return;
    console.log(`   🖼️  Images: ${images.length} image(s) will be ${images.length > 0 ? 'added/updated' : 'removed'}`);
    if (images.length > 0) {
      images.slice(0, 3).forEach((img, idx) => {
        const url = img.src || img;
        const filename = url.split('/').pop() || 'unknown';
        console.log(`      ${idx + 1}. ${filename}`);
      });
      if (images.length > 3) {
        console.log(`      ... and ${images.length - 3} more images`);
      }
    }
  },
  error: (title, sku, error) => {
    console.log(`❌ ERROR: "${title}" (SKU: ${sku || 'N/A'}) - ${error}`);
  },
  progress: (current, total, successful, failed, skipped) => {
    const percentage = Math.round((current / total) * 100);
    console.log(`📊 Progress: ${current}/${total} (${percentage}%) - ✅${successful} ❌${failed} ⏭️${skipped}`);
  },
  inventory: (productId, variantCount, successCount) => {
    if (successCount === variantCount) {
      console.log(`📦 INVENTORY: Product ${productId} - All ${variantCount} variants updated`);
    } else {
      console.log(`⚠️  INVENTORY: Product ${productId} - ${successCount}/${variantCount} variants updated`);
    }
  }
};

// ========================================================================
// HTTP Clients
// ========================================================================

const amrodClient = axios.create({
  baseURL: AMROD_BASE_URL,
  headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
  timeout: 120000
});

const shopifyClient = axios.create({
  baseURL: SHOPIFY_BASE_URL,
  headers: {
    'X-Shopify-Access-Token': SHOPIFY_ADMIN_API_TOKEN,
    'Content-Type': 'application/json',
    'Accept': 'application/json'
  },
  timeout: 60000
});

// ========================================================================
// Authentication & Data Fetching
// ========================================================================

async function testAuth() {
  console.log('▶ Testing Shopify authentication...');
  try {
    const res = await shopifyClient.get('/shop.json');
    console.log('✅ Shopify auth OK:', res.data.shop.name);
  } catch (err) {
    console.error('❌ Shopify auth failed:', err.response?.data || err.message);
    process.exit(1);
  }
}

async function getAmrodToken() {
  console.log('▶ Getting Amrod authentication token...');
  try {
    const res = await axios.post(AMROD_AUTH_URL, {
      UserName: AMROD_EMAIL,
      Password: AMROD_PASSWORD,
      CustomerCode: AMROD_CUSTOMER_CODE
    });
    const token = res.data.token || res.data.access_token;
    if (!token) throw new Error('No token returned');
    console.log('✅ Amrod token received');
    return token;
  } catch (err) {
    console.error('❌ Amrod auth failed:', err.response?.data || err.message);
    process.exit(1);
  }
}

async function fetchProducts(token) {
  console.log('▶ Fetching products from Amrod...');
  const res = await amrodClient.get('/Products/GetProductsAndBranding', {
    headers: { Authorization: `Bearer ${token}` }
  });
  const data = Array.isArray(res.data) ? res.data : res.data.Products || [];
  console.log(`✅ ${data.length} products fetched`);
  return data;
}

async function fetchStock(token) {
  console.log('▶ Fetching stock data from Amrod...');
  const res = await amrodClient.get('/Stock', {
    headers: { Authorization: `Bearer ${token}` }
  });
  const data = Array.isArray(res.data) ? res.data : res.data.Stock || [];
  console.log(`✅ ${data.length} stock items fetched`);
  return data;
}

async function fetchPrices(token) {
  console.log('▶ Fetching prices from Amrod...');
  const endpoints = ['/Prices', '/Prices/'];
  let res = null;
  
  for (const ep of endpoints) {
    try {
      res = await amrodClient.get(ep, {
        headers: { Authorization: `Bearer ${token}` }
      });
      console.log(`✅ Fetched prices from ${ep}`);
      break;
    } catch (err) {
      if (err.response?.status === 404) {
        console.warn(`⚠️ ${ep} returned 404, trying next…`);
      } else {
        throw err;
      }
    }
  }
  
  if (!res) {
    console.error('❌ Unable to fetch prices: both /Prices and /Prices/ returned 404');
    return [];
  }
  
  const data = Array.isArray(res.data) ? res.data : res.data.Prices || [];
  console.log(`✅ ${data.length} prices fetched`);
  return data;
}

async function fetchInclusiveBranding(token) {
  console.log('▶ Fetching inclusive branding data...');
  const res = await amrodClient.get('/InclusiveBrandings', {
    headers: { Authorization: `Bearer ${token}` }
  });
  const data = Array.isArray(res.data) ? res.data : res.data.InclusiveBrandings || [];
  console.log(`✅ ${data.length} inclusive branding prices fetched`);
  return data;
}

async function fetchLocationId() {
  console.log('▶ Fetching Shopify location ID...');
  const res = await shopifyClient.get('/locations.json');
  const loc = res.data.locations?.[0]?.id;
  console.log('✅ Location ID:', loc);
  return loc;
}

// ========================================================================
// Shopify Product Management
// ========================================================================

async function fetchExistingMaps() {
  console.log('🔍 Loading existing Shopify products...');
  const skuMap = new Map();
  const handleMap = new Map();
  const optionOrderMap = new Map();
  const existingProductData = new Map(); // For smart comparison

  // Build SKU map
  let pageInfo = null;
  const vParams = new URLSearchParams({ limit: '250' });
  
  do {
    const vUrl = new URL(`${SHOPIFY_BASE_URL}/variants.json`);
    vUrl.search = vParams.toString();
    const vRes = await fetch(vUrl, {
      headers: { 'X-Shopify-Access-Token': SHOPIFY_ADMIN_API_TOKEN }
    });
    
    if (!vRes.ok) throw new Error(`Failed fetching variants: ${vRes.status}`);
    const { variants } = await vRes.json();
    
    for (const v of variants) {
      if (v.sku) skuMap.set(v.sku.toUpperCase(), v.product_id);
    }
    
    const link = vRes.headers.get('link');
    const m = link?.match(/<[^>]+page_info=([^&>]+)[^>]*>; rel="next"/);
    pageInfo = m?.[1] || null;
    if (pageInfo) vParams.set('page_info', pageInfo);
  } while (pageInfo);
  
  console.log(`  • Loaded ${skuMap.size} SKUs`);

  // Build handle map & option orders & product data
  pageInfo = null;
  const pParams = new URLSearchParams({ limit: '250', fields: 'id,handle,options,title,variants' });
  
  do {
    const pUrl = new URL(`${SHOPIFY_BASE_URL}/products.json`);
    pUrl.search = pParams.toString();
    const pRes = await fetch(pUrl, {
      headers: { 'X-Shopify-Access-Token': SHOPIFY_ADMIN_API_TOKEN }
    });
    
    if (!pRes.ok) throw new Error(`Failed fetching products: ${pRes.status}`);
    const { products } = await pRes.json();
    
    for (const p of products) {
      if (p.handle) handleMap.set(p.handle, p.id);
      
      // Store product data for comparison
      existingProductData.set(p.id, {
        title: p.title,
        handle: p.handle,
        variants: p.variants || []
      });
      
      // Also index by primary SKU
      const primarySku = p.variants?.[0]?.sku;
      if (primarySku) {
        existingProductData.set(primarySku.toUpperCase(), {
          title: p.title,
          handle: p.handle,
          variants: p.variants || []
        });
      }
      
      // Track existing option orders
      if (p.options && p.options.length >= 2) {
        const firstOption = p.options[0]?.name?.toLowerCase();
        const secondOption = p.options[1]?.name?.toLowerCase();
        if (firstOption && secondOption) {
          optionOrderMap.set(p.id, {
            first: firstOption,
            second: secondOption,
            needsSwap: firstOption.includes('size') && secondOption.includes('colour')
          });
        }
      }
    }
    
    const link = pRes.headers.get('link');
    const m = link?.match(/<[^>]+page_info=([^&>]+)[^>]*>; rel="next"/);
    pageInfo = m?.[1] || null;
    if (pageInfo) pParams.set('page_info', pageInfo);
  } while (pageInfo);
  
  console.log(`  • Loaded ${handleMap.size} handles`);
  
  const needsSwap = Array.from(optionOrderMap.values()).filter(o => o.needsSwap).length;
  if (needsSwap > 0) {
    console.log(`  • Found ${needsSwap} products with Size→Colour order that need swapping`);
  }

  return { skuMap, handleMap, optionOrderMap, existingProductData };
}

// Group Amrod products by simpleCode (parent code)
function groupByParent(products) {
  const grouped = new Map();
  
  products.forEach(prod => {
    const key = (prod.simpleCode || prod.simplecode || '').toLowerCase();
    if (!key) return;
    
    let variants = Array.isArray(prod.variants) && prod.variants.length > 0 ? prod.variants : [prod];
    variants.forEach(variant => {
      variant._parent = prod; // keep parent reference
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(variant);
    });
  });
  
  return grouped;
}

async function findProductByHandle(handle) {
  try {
    const res = await shopifyClient.get('/products.json', {
      params: { handle }
    });
    const prod = res.data.products?.[0];
    return prod ? prod : null;
  } catch (err) {
    return null;
  }
}

// ========================================================================
// Product Transformation & Metafields
// ========================================================================

function generateMetafields(amrodProduct) {
  const skip = new Set([
    'productName', 'description', 'longDescription', 'brand', 'type', 'categories', 'variants', 'images',
    'title', 'body_html', 'vendor', 'handle', 'tags'  // Skip main product fields
  ]);
  
  // EXACT metafield type mapping from your actual Shopify store metafields
  const amrodFieldTypeMap = {
    'simplecode': 'single_line_text_field',
    'fullcode': 'single_line_text_field',
    'productname': 'single_line_text_field',
    'inventorytype': 'single_line_text_field',
    'behaviour': 'single_line_text_field',
    'promotion': 'single_line_text_field',
    'type': 'single_line_text_field',
    'categories': 'json',
    'description': 'multi_line_text_field',
    'images': 'json',
    'decoupled': 'boolean',
    'maximum': 'number_integer',
    'minimum': 'number_integer',
    'incrementedby': 'number_integer',
    'islogo24': 'single_line_text_field',
    'categorisedattribute': 'json',
    'relatedcodes': 'single_line_text_field',
    'matchingcodes': 'single_line_text_field',
    'groupingcodes': 'single_line_text_field',
    'keywords': 'single_line_text_field',
    'brandings': 'json',
    'fullbrandingguide': 'single_line_text_field',
    'categorypath': 'single_line_text_field',
    'category_path': 'single_line_text_field',  // Use underscore version from dump
    'brandingpositions': 'single_line_text_field', 
    'branding_positions': 'single_line_text_field',  // Use underscore version from dump
    'brandingmethods': 'single_line_text_field',
    'branding_methods': 'single_line_text_field',  // Use underscore version from dump
    'printsizes': 'single_line_text_field',
    'print_sizes': 'single_line_text_field',  // Use underscore version from dump
    'brandingcolors': 'single_line_text_field',
    'branding_colors': 'single_line_text_field',  // Use underscore version from dump
    'material': 'single_line_text_field',
    'displaycountryoforigin': 'single_line_text_field',
    'brand': 'json',
    'colourimages': 'json',
    'inclusivebranding': 'json',
    'gender': 'single_line_text_field',
    'companioncodes': 'single_line_text_field',
    'madetoorder': 'multi_line_text_field',
    'madetoordermessage': 'multi_line_text_field',
    'requiredbrandingpositions': 'json',
    'brandingtemplates': 'json',
    'minimumorder': 'single_line_text_field',
    'minimum_order': 'single_line_text_field',  // Use underscore version from dump
    'maximumorder': 'single_line_text_field',
    'maximum_order': 'single_line_text_field',  // Use underscore version from dump
    'increment': 'single_line_text_field',
    
    // Underscore versions from actual dump (different types!)
    'simple_code': 'single_line_text_field',
    'full_code': 'single_line_text_field', 
    'inventory_type': 'single_line_text_field',
    'related_codes': 'single_line_text_field',  // NOTE: different from relatedcodes (json)
    'full_branding_guide': 'single_line_text_field',  // NOTE: different from fullbrandingguide (json)
    'is_logo24': 'single_line_text_field',  // NOTE: different from islogo24 (boolean)
    
    // NEW: Product dimensions and packaging (conservative types)
    'productdimensions': 'single_line_text_field',  // Use text for safety
    'packagingdimensions': 'single_line_text_field',  // Use text for safety
    'productlength': 'single_line_text_field',  // Use text for safety 
    'productwidth': 'single_line_text_field',  // Use text for safety
    'productweight': 'single_line_text_field',  // Use text for safety
    'cartonsizedimensionl': 'single_line_text_field',  // Use text for safety
    'cartonsizedimensionw': 'single_line_text_field',  // Use text for safety
    'cartonsizedimensionh': 'single_line_text_field',  // Use text for safety
    'piecespercarton': 'single_line_text_field',  // Use text for safety
    'cartonweight': 'single_line_text_field',  // Use text for safety
    
    // NEW: Enhanced branding info (these exist, keep json)
    'logo24branding': 'json',
    'logo24brandingguide': 'single_line_text_field',  // Likely text URL
    'nocobrandingpositions': 'json',
    
    // NEW: Enhanced product info (conservative types)
    'fit': 'single_line_text_field',
    'feature': 'single_line_text_field',
    'groupingcodegiftsets': 'single_line_text_field',
    'components': 'single_line_text_field',  // Use text for safety
    'longdescription': 'multi_line_text_field'
  };

  // Helper function to validate metafield values
  function isValidMetafieldValue(val, expectedType) {
    if (val === null || val === undefined) return false;
    
    if (expectedType === 'boolean') {
      return typeof val === 'boolean' || val === 'true' || val === 'false' || val === true || val === false;
    }
    
    if (expectedType === 'number_integer') {
      const num = Number(val);
      return !isNaN(num) && Number.isInteger(num);
    }
    
    if (expectedType === 'json') {
      if (typeof val === 'object') {
        // For JSON fields, ensure objects are valid and not empty
        if (Array.isArray(val)) {
          return val.length > 0 && val.every(item => 
            typeof item === 'object' && 
            item !== null && 
            !hasNullValues(item)
          );
        } else {
          return Object.keys(val).length > 0 && !hasNullValues(val);
        }
      }
      return false;
    }
    
    if (expectedType === 'variant_reference') {
      // Skip variant reference fields as they need special handling
      return false;
    }
    
    // For text fields, accept any value that can be stringified
    if (expectedType.includes('text_field')) {
      if (typeof val === 'object') {
        // Check if object can be safely stringified
        try {
          const stringified = JSON.stringify(val);
          return stringified !== '{}' && stringified !== '[]' && stringified !== 'null';
        } catch (err) {
          return false;
        }
      }
      return val !== '' && val !== null && val !== undefined;
    }
    
    if (typeof val === 'string' && val.trim() === '') return false;
    if (Array.isArray(val) && val.length === 0) return false;
    if (typeof val === 'object' && Object.keys(val).length === 0) return false;
    
    return true;
  }
  
  // Helper function to check for null values in objects (causes JSON validation errors)
  function hasNullValues(obj) {
    if (typeof obj !== 'object' || obj === null) return obj === null;
    
    for (const value of Object.values(obj)) {
      if (value === null || value === undefined) return true;
      if (typeof value === 'object' && hasNullValues(value)) return true;
    }
    return false;
  }

  // Helper function to format value for metafield type
  function formatValueForType(val, type) {
    switch (type) {
      case 'boolean':
        if (typeof val === 'boolean') return val;
        return val === 'true' || val === true;
      
      case 'number_integer':
        return parseInt(val, 10);
      
      case 'json':
        return typeof val === 'object' ? JSON.stringify(val) : val;
      
      case 'multi_line_text_field':
      case 'single_line_text_field':
        // For text fields, if it's an object, stringify it
        if (typeof val === 'object') {
          return JSON.stringify(val);
        }
        return String(val).trim();
      
      case 'variant_reference':
      default:
        return String(val).trim();
    }
  }

  const metafields = [];
  
  // Map Amrod field names to existing Shopify metafield keys (from actual metafield dump)
  const existingMetafieldKeys = {
    // Direct mappings to existing metafield keys (no transformation needed)
    'simplecode': 'simplecode',
    'fullcode': 'fullcode', 
    'productname': 'productname',
    'inventorytype': 'inventorytype',
    'behaviour': 'behaviour',
    'promotion': 'promotion',
    'type': 'type',
    'categories': 'categories',
    'description': 'description',
    'images': 'images',
    'decoupled': 'decoupled',
    'maximum': 'maximum',
    'minimum': 'minimum',
    'incrementedby': 'incrementedby',
    'islogo24': 'islogo24',
    'categorisedattribute': 'categorisedattribute',
    'relatedcodes': 'relatedcodes',
    'matchingcodes': 'matchingcodes',
    'groupingcodes': 'groupingcodes',
    'keywords': 'keywords',
    'brandings': 'brandings',
    'fullbrandingguide': 'fullbrandingguide',
    'material': 'material',
    'displaycountryoforigin': 'displaycountryoforigin',
    'brand': 'brand',
    'colourimages': 'colourimages',
    'inclusivebranding': 'inclusivebranding',
    'gender': 'gender',
    'companioncodes': 'companioncodes',
    'madetoorder': 'madetoorder',
    'madetoordermessage': 'madetoordermessage',
    'requiredbrandingpositions': 'requiredbrandingpositions',
    'brandingtemplates': 'brandingtemplates',
    'longdescription': 'longdescription',
    'fit': 'fit',
    'feature': 'feature',
    'logo24branding': 'logo24branding',
    'logo24brandingguide': 'logo24brandingguide',
    'nocobrandingpositions': 'nocobrandingpositions',
    
    // Fields with underscores (existing metafield format)  
    'categorypath': 'category_path',
    'brandingpositions': 'branding_positions', 
    'brandingmethods': 'branding_methods',
    'printsizes': 'print_sizes',
    'brandingcolors': 'branding_colors',
    'minimumorder': 'minimum_order',
    'maximumorder': 'maximum_order',
    
    // Handle common field name variations
    'brandingcolours': 'branding_colors',  // UK spelling
    'brandcode': 'brand',                  // Brand code maps to brand
    'brandname': 'brand',                  // Brand name maps to brand
    'brandlogo': 'brand',                  // Brand logo maps to brand
    'fullbrandingguide': 'full_branding_guide',  // Use underscore version (single_line_text_field)
    'brandingguide': 'full_branding_guide',  // Use underscore version (single_line_text_field)
    'countryoforigin': 'displaycountryoforigin',
    'productCode': 'simple_code',  // Use underscore version 
    'productDescription': 'description',
    'simpleCode': 'simple_code',  // Use underscore version
    'fullCode': 'full_code',  // Use underscore version
    'inventoryType': 'inventory_type',  // Use underscore version
    'relatedCodes': 'related_codes',  // Use underscore version (single_line_text_field)
    'isLogo24': 'is_logo24',  // Use underscore version (single_line_text_field)
    'relatedcodes': 'related_codes',  // Use underscore version (single_line_text_field)
    'islogo24': 'is_logo24',  // Use underscore version (single_line_text_field)
    'brandings': 'branding_positions',  // Use simpler single_line_text_field version
    'categorisedattribute': 'categorisedattribute',  // Keep as json
    'requiredbrandingpositions': 'branding_positions',  // Use simpler version
    'brandingtemplates': 'brandingtemplates',  // Keep as json
    
    // NEW: Dimension and packaging mappings
    'productdimensions': 'productdimensions',
    'packagingdimensions': 'packagingdimensions',
    'productlength': 'productlength',
    'productwidth': 'productwidth', 
    'productweight': 'productweight',
    'cartonsizedimensionl': 'cartonsizedimensionl',
    'cartonsizedimensionw': 'cartonsizedimensionw',
    'cartonsizedimensionh': 'cartonsizedimensionh',
    'piecespercarton': 'piecespercarton',
    'cartonweight': 'cartonweight',
    
    // NEW: Enhanced branding mappings
    'logo24branding': 'logo24branding',
    'logo24brandingguide': 'logo24brandingguide',
    'nocobrandingpositions': 'nocobrandingpositions',
    
    // NEW: Enhanced product info mappings
    'fit': 'fit',
    'feature': 'feature',
    'groupingcodegiftsets': 'groupingcodegiftsets',
    'components': 'components',
    'longdescription': 'longdescription'
  };

  // Process all valid fields
  Object.entries(amrodProduct).forEach(([key, val]) => {
    if (skip.has(key) || metafields.length >= 15) return;
    
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    const shopifyKey = existingMetafieldKeys[normalizedKey] || normalizedKey;
    const expectedType = amrodFieldTypeMap[normalizedKey] || 'single_line_text_field';
    
    // Debug logging for problematic fields
    if (typeof val === 'object' && expectedType === 'single_line_text_field') {
      console.log(`DEBUG: Field "${key}" (shopify key: "${shopifyKey}") -> converting object to text for single_line_text_field`);
    }
    
    if (isValidMetafieldValue(val, expectedType)) {
      try {
        const formattedValue = formatValueForType(val, expectedType);
        
        metafields.push({
          namespace: 'amrod',
          key: shopifyKey,
          type: expectedType,
          value: formattedValue
        });
      } catch (err) {
        // Skip fields that can't be formatted properly
        console.warn(`Warning: Could not format metafield ${key}:`, err.message);
      }
    }
  });

  // Add dimensional data from the first variant if available
  if (amrodProduct.variants && amrodProduct.variants.length > 0) {
    const firstVariant = amrodProduct.variants[0];
    
    // Add product dimensions
    if (firstVariant.productDimension) {
      const productDim = firstVariant.productDimension;
      
      // Individual dimension fields (as text for safety)
      if (productDim.length) {
        metafields.push({
          namespace: 'amrod',
          key: 'productlength',
          type: 'single_line_text_field',
          value: `${productDim.length}cm`
        });
      }
      if (productDim.width) {
        metafields.push({
          namespace: 'amrod',
          key: 'productwidth',
          type: 'single_line_text_field',
          value: `${productDim.width}cm`
        });
      }
      if (productDim.weight) {
        metafields.push({
          namespace: 'amrod',
          key: 'productweight',
          type: 'single_line_text_field',
          value: `${productDim.weight}kg`
        });
      }
      
      // Combined product dimensions as formatted text
      metafields.push({
        namespace: 'amrod',
        key: 'productdimensions',
        type: 'single_line_text_field',
        value: `L:${productDim.length}cm × W:${productDim.width}cm × Weight:${productDim.weight}kg`
      });
    }
    
    // Add packaging dimensions
    if (firstVariant.packagingAndDimension) {
      const packDim = firstVariant.packagingAndDimension;
      
      // Individual packaging fields (as text for safety)
      if (packDim.cartonSizeDimensionL) {
        metafields.push({
          namespace: 'amrod',
          key: 'cartonsizedimensionl',
          type: 'single_line_text_field',
          value: `${packDim.cartonSizeDimensionL}cm`
        });
      }
      if (packDim.cartonSizeDimensionW) {
        metafields.push({
          namespace: 'amrod',
          key: 'cartonsizedimensionw',
          type: 'single_line_text_field',
          value: `${packDim.cartonSizeDimensionW}cm`
        });
      }
      if (packDim.cartonSizeDimensionH) {
        metafields.push({
          namespace: 'amrod',
          key: 'cartonsizedimensionh',
          type: 'single_line_text_field',
          value: `${packDim.cartonSizeDimensionH}cm`
        });
      }
      if (packDim.piecesPerCarton) {
        metafields.push({
          namespace: 'amrod',
          key: 'piecespercarton',
          type: 'single_line_text_field',
          value: `${packDim.piecesPerCarton} pieces`
        });
      }
      if (packDim.cartonWeight) {
        metafields.push({
          namespace: 'amrod',
          key: 'cartonweight',
          type: 'single_line_text_field',
          value: `${packDim.cartonWeight}kg`
        });
      }
      
      // Combined packaging dimensions as formatted text
      metafields.push({
        namespace: 'amrod',
        key: 'packagingdimensions',
        type: 'single_line_text_field',
        value: `Carton: ${packDim.cartonSizeDimensionL}×${packDim.cartonSizeDimensionW}×${packDim.cartonSizeDimensionH}cm, ${packDim.piecesPerCarton} pieces, ${packDim.cartonWeight}kg`
      });
    }
  }

  return metafields;
}

// ========================================================================
// Main Sync Function
// ========================================================================

// Smart comparison function
function needsProductUpdate(newProductData, existingProduct) {
  if (!existingProduct) return { needsUpdate: true, reason: 'Product does not exist' };

  const changes = [];

  // Check title
  if (newProductData.title !== existingProduct.title) {
    changes.push(`Title: "${existingProduct.title}" → "${newProductData.title}"`);
  }

  // Check variants (price, stock)
  const existingVariants = new Map();
  (existingProduct.variants || []).forEach(variant => {
    existingVariants.set(variant.sku, variant);
  });

  newProductData.variants.forEach(newVariant => {
    const existing = existingVariants.get(newVariant.sku);
    if (!existing) {
      changes.push(`New variant: ${newVariant.sku}`);
    } else {
      // Check price
      const existingPrice = parseFloat(existing.price || 0);
      const newPrice = parseFloat(newVariant.price);
      if (Math.abs(existingPrice - newPrice) > 0.01) {
        changes.push(`${newVariant.sku} price: $${existingPrice} → $${newPrice}`);
      }

      // Check stock
      if (existing.inventory_quantity !== newVariant.inventory_quantity) {
        changes.push(`${newVariant.sku} stock: ${existing.inventory_quantity} → ${newVariant.inventory_quantity}`);
      }
      
      // Check variant options (to detect color/size swap fixes)
      if (existing.option1 !== newVariant.option1 || existing.option2 !== newVariant.option2) {
        changes.push(`${newVariant.sku} options: "${existing.option1}/${existing.option2}" → "${newVariant.option1}/${newVariant.option2}"`);
      }
    }
  });
  
  // Always update if we have options to ensure color/size assignments are correct
  if (newProductData.options && newProductData.options.length > 0) {
    changes.push(`Variant options will be updated to ensure correct color/size assignment`);
  }

  if (changes.length === 0) {
    return { needsUpdate: false, reason: 'No changes detected' };
  }

  return { 
    needsUpdate: true, 
    reason: `${changes.length} changes detected`,
    changes: changes.slice(0, 3) // Show first 3 changes
  };
}

async function syncProduct(parentCode, variants, priceMap, stockMap, existingMaps, locationId) {
  const parent = variants[0]._parent;
  const handle = slugify(parent.productName || parent.description || parent.simpleCode || parent.simplecode);
  
  // Build enhanced tags
  const tags = new Set();
  if (parent.tags) parent.tags.split(',').map(t => t.trim()).forEach(t => tags.add(t));
  if (parent.keywords) parent.keywords.split(',').map(t => t.trim()).forEach(t => tags.add(t));
  if (Array.isArray(parent.categories)) {
    parent.categories.forEach(cat => {
      if (cat.name) tags.add(cat.name);
      if (cat.path) cat.path.split('/').map(p => p.trim()).forEach(t => tags.add(t));
    });
  }
  
  // Add product attribute tags
  if (parent.material) tags.add(parent.material);
  if (parent.gender) tags.add(parent.gender);
  if (parent.fit) tags.add(parent.fit);
  if (parent.feature) tags.add(parent.feature);
  
  // Add promotional tags
  if (parent.promotion && parent.promotion !== "0") tags.add('On Sale');
  if (parent.isLogo24) tags.add('Logo24');
  if (Array.isArray(parent.inclusiveBranding) && parent.inclusiveBranding.length > 0) {
    tags.add('Free Branding');
  }
  
  // Add inventory type tags
  if (parent.inventoryType) {
    const inventoryTypes = {
      '1': 'In Stock',
      '2': 'Low Stock', 
      '3': 'Out of Stock',
      '4': 'Pre-Order',
      '5': 'Made to Order'
    };
    if (inventoryTypes[parent.inventoryType]) {
      tags.add(inventoryTypes[parent.inventoryType]);
    }
  }
  
  if (!tags.size) tags.add('amrod');

  // Collect images
  const imagesSet = new Set();
  [parent.Images, parent.colourImages, parent.BrandingImages, parent.components]
    .forEach(src => {
      if (Array.isArray(src)) src.forEach(o => collectImageURLs(o, imagesSet, new Set()));
      else if (typeof src === 'object') collectImageURLs(src, imagesSet, new Set());
    });
  collectImageURLs(parent, imagesSet, new Set());
  
  // Also collect color-specific images from variants
  if (Array.isArray(parent.colourImages)) {
    parent.colourImages.forEach(colorGroup => {
      if (Array.isArray(colorGroup.images)) {
        colorGroup.images.forEach(img => collectImageURLs(img, imagesSet, new Set()));
      }
    });
  }
  
  // Filter out existing images to avoid re-uploading
  const productDataMap = existingMaps.existingProductData;
  const productSkuForImages = variants[0] ? extractSku(variants[0]).toUpperCase() : null;
  const existingProductForImages = productSkuForImages ? productDataMap.get(productSkuForImages) : null;
  
  let images = Array.from(imagesSet).map(src => ({ src }));
  
  // If product exists, filter out images that already exist
  if (existingProductForImages && existingProductForImages.images && existingProductForImages.images.length > 0) {
    const existingImageUrls = new Set(existingProductForImages.images.map(img => img.src));
    const newImages = images.filter(img => !existingImageUrls.has(img.src));
    
    if (newImages.length < images.length) {
      console.log(`   📸 Skipping ${images.length - newImages.length} existing images, adding ${newImages.length} new images`);
    }
    
    images = newImages;
  }

  // Determine product options
  let hasSize = variants.some(v => v.codeSizeName || v.codeSize);
  let hasColour = variants.some(v => v.codeColourName || v.codeColour);
  let multiVariant = variants.length > 1;

  // Build variant objects with proper options
  const variantObjs = variants.map((variant, idx) => {
    const sku = extractSku(variant);
    const price = priceMap.get(sku) || 0;
    const qty = stockMap.get(sku) || 0;

    const variantData = {
      sku,
      price: calculatePrice(price).toFixed(2),
      cost: price.toFixed(2),
      inventory_management: 'shopify',
      inventory_quantity: qty
    };

    // Only add options for products with multiple variants or meaningful variations
    if (multiVariant || hasSize || hasColour) {
      // Correct assignment: field names match their actual data content
      // option1 (Colour) should get color data (codeColourName), option2 (Size) should get size data (codeSizeName)
      let option1 = hasColour ? (variant.codeColourName || variant.codeColour || 'Default') : undefined;
      let option2 = hasSize ? (variant.codeSizeName || variant.codeSize || undefined) : undefined;

      // If no size/colour and multi-variant, use unique value
      if (!hasSize && !hasColour && multiVariant) {
        option1 = sku; // Use SKU for uniqueness
      }
      // Fallback to default if needed
      if (!option1) option1 = 'Default';

      variantData.option1 = option1;
      if (option2) variantData.option2 = option2;
    }

    // Note: Color-specific variant images will be handled in a future enhancement
    // For now, all variants will use the product's main images

    return variantData;
  });

  // Set up Shopify options - handle existing vs new products
  let options = [];
  let shouldBeSimpleProduct = !multiVariant && !hasSize && !hasColour;
  
  if (!shouldBeSimpleProduct) {
    // Put Colour first, then Size to match the corrected option1/option2 assignment
    if (hasColour) options.push({ name: 'Colour' });
    if (hasSize) options.push({ name: 'Size' });
    // Only add Title option if we have multiple variants but no size/colour
    if (!hasColour && !hasSize && multiVariant) {
      options.push({ name: 'Title' });
    }
  } else {
    // For single variant products, we need to handle existing products differently
    // If it's an existing product with options, we'll need to convert it using GraphQL
    // For new products, we can use empty options array
    options = []; // This will only work for new products
  }

  // Remove undefined option2 if not needed
  variantObjs.forEach(v => { 
    if (!options.find(o => o.name === 'Size')) delete v.option2; 
  });

  // Generate metafields
  let metafields = generateMetafields(parent);
  
  // Filter out existing metafields to avoid conflicts
  if (existingProductForImages && existingProductForImages.metafields && existingProductForImages.metafields.length > 0) {
    const existingMetafieldKeys = new Set(
      existingProductForImages.metafields.map(mf => `${mf.namespace}.${mf.key}`)
    );
    
    const newMetafields = metafields.filter(mf => !existingMetafieldKeys.has(`${mf.namespace}.${mf.key}`));
    
    if (newMetafields.length < metafields.length) {
      console.log(`   🏷️  Skipping ${metafields.length - newMetafields.length} existing metafields, adding ${newMetafields.length} new metafields`);
    }
    
    metafields = newMetafields;
  }

  // Extract vendor from brand metafield
  let vendor = 'Amrod'; // Default vendor
  if (parent.brand && typeof parent.brand === 'object' && parent.brand.name) {
    vendor = parent.brand.name;
  }

  // Enhanced description with additional information
  let enhancedDescription = parent.longDescription || parent.description || '';
  
  // Add inclusive branding information
  if (Array.isArray(parent.inclusiveBranding) && parent.inclusiveBranding.length > 0) {
    const inclusiveDeals = parent.inclusiveBranding.map(deal => {
      return `<li><strong>FREE:</strong> ${deal.inclusiveBrandingName || deal.brandingMethod} (Min qty: ${deal.minQuantity || 1})</li>`;
    }).join('');
    
    enhancedDescription += `\n\n<div class="inclusive-branding"><h4>🎯 Included Free Branding:</h4><ul>${inclusiveDeals}</ul></div>`;
  }
  
  // Add made-to-order information
  if (parent.madeToOrder && parent.madeToOrder.trim()) {
    enhancedDescription += `\n\n<div class="made-to-order"><h4>📦 Made to Order:</h4><p>${parent.madeToOrder}</p></div>`;
  }
  if (parent.madeToOrderMessage && parent.madeToOrderMessage.trim()) {
    enhancedDescription += `\n\n<div class="made-to-order-message"><p><em>${parent.madeToOrderMessage}</em></p></div>`;
  }
  
  // Add dimensional information for customer reference
  if (variants.length > 0 && variants[0].productDimension) {
    const dim = variants[0].productDimension;
    if (dim.length || dim.width || dim.weight) {
      const dimensions = [];
      if (dim.length) dimensions.push(`L: ${dim.length}cm`);
      if (dim.width) dimensions.push(`W: ${dim.width}cm`);
      if (dim.weight) dimensions.push(`Weight: ${dim.weight}kg`);
      
      enhancedDescription += `\n\n<div class="product-dimensions"><h4>📏 Product Dimensions:</h4><p>${dimensions.join(' × ')}</p></div>`;
    }
  }
  
  // Add promotional status
  if (parent.promotion && parent.promotion !== "0") {
    enhancedDescription += `\n\n<div class="promotion"><h4>🏷️ Special Offer</h4><p>This product is currently on promotion!</p></div>`;
  }

  // Always include variants and options to fix color/size swap - even for existing products
  const payload = {
    product: {
      title: parent.productName || parent.description || 'Untitled',
      body_html: enhancedDescription,
      vendor: vendor,
      handle,
      tags: Array.from(tags),
      images,
      options,
      variants: variantObjs,  // ALWAYS update variants to fix color/size issues
      metafields
    }
  };
  
  // For existing products, ensure we always update variants to fix color/size swap
  if (existingProductForImages) {
    console.log(`   🔄 EXISTING PRODUCT: Will update variants to fix any color/size assignment issues`);
  }

  // Check for existing product and handle option order swapping
  const { skuMap, handleMap, optionOrderMap, existingProductData } = existingMaps;
  const primarySku = variantObjs[0]?.sku.toUpperCase();
  
  let existingId = primarySku ? skuMap.get(primarySku) : null;
  let matchMethod = existingId ? 'SKU' : null;
  
  // Fallback by handle
  if (!existingId && handleMap.has(handle)) {
    existingId = handleMap.get(handle);
    matchMethod = 'handle';
  }

  // Smart comparison check for existing products
  if (existingId) {
    const existingProduct = existingProductData.get(existingId) || existingProductData.get(primarySku);
    if (existingProduct) {
      const comparison = needsProductUpdate(payload.product, existingProduct);
      
      if (!comparison.needsUpdate) {
        console.log(`⏭️ SKIP: "${payload.product.title}" (${primarySku}) - ${comparison.reason}`);
        return { success: true, skipped: true, reason: comparison.reason };
      }
      
      // Show what will be updated
      if (comparison.changes) {
        console.log(`🔄 UPDATE NEEDED: "${payload.product.title}" (${primarySku}) - ${comparison.reason}`);
        comparison.changes.forEach(change => {
          console.log(`   • ${change}`);
        });
      }
      
      // Check if existing product needs conversion to simple product
      if (shouldBeSimpleProduct && existingProduct.variants && existingProduct.variants.length === 1) {
        console.log(`🔧 DETECTED: Product needs conversion to simple product (currently has variant options)`);
        // For existing products that need to become simple, we need special handling
        // This requires GraphQL conversion like your script - skipping for now
        console.log(`⚠️ SKIP: Conversion to simple product requires manual GraphQL process`);
        console.log(`   Run your default-variant-fixer.js script to clean this up`);
        return { success: false, error: 'Needs conversion to simple product' };
      }
    }
  }

  // Check if option order needs swapping
  let needsOptionSwap = false;
  if (existingId && optionOrderMap.has(existingId)) {
    const existing = optionOrderMap.get(existingId);
    needsOptionSwap = existing.needsSwap;
    if (needsOptionSwap) {
      // Swap variant option values to match new Colour→Size order
      variantObjs.forEach(v => {
        const temp = v.option1;
        v.option1 = v.option2; // Size becomes option1
        v.option2 = temp;      // Colour becomes option2
      });
    }
  }

  // Log the action with enhanced details
  if (existingId) {
    logLive.update(payload.product.title, primarySku, matchMethod, variantObjs.length, metafields.length, needsOptionSwap);
    
    // Show detailed changes for updates
    const changes = [];
    if (needsOptionSwap) changes.push('Option order: Size→Colour becomes Colour→Size');
    changes.push(`${variantObjs.length} variants will be updated`);
    changes.push(`${metafields.length} metafields will be synced`);
    if (images.length > 0) changes.push(`${images.length} images will be updated`);
    
    logLive.updateDetails(changes);
    
    // Get existing product for comparison (only in dry run for performance)
    if (IS_DRY_RUN) {
      try {
        const existingRes = await shopifyClient.get(`/products/${existingId}.json`);
        const existingProduct = existingRes.data.product;
        logLive.variantDetails(variantObjs, existingProduct.variants);
      } catch (err) {
        // Continue without existing comparison if fetch fails
        logLive.variantDetails(variantObjs);
      }
    } else {
      logLive.variantDetails(variantObjs);
    }
    
  } else {
    logLive.create(payload.product.title, primarySku, variantObjs.length, metafields.length);
    logLive.variantDetails(variantObjs);
  }
  
  // Show metafield and image details
  logLive.metafieldDetails(metafields);
  logLive.imageDetails(images);

  if (IS_DRY_RUN) {
    const actionType = existingId ? 'UPDATE' : 'CREATE';
    const swapNote = needsOptionSwap ? ' + option swap' : '';
    console.log(`   [DRY RUN] Would ${actionType} "${payload.product.title}"${swapNote}`);
    return { success: true, dryRun: true };
  }

  try {
    let shopProduct;

    if (existingId) {
      // Update existing product
      const res = await shopifyClient.put(`/products/${existingId}.json`, payload);
      shopProduct = res.data.product;
      
      // Update inventory for each variant
      for (const variant of shopProduct.variants) {
        const local = variantObjs.find(v => v.sku === variant.sku);
        if (!local) continue;
        
        try {
          await shopifyClient.put(`/variants/${variant.id}.json`, {
            variant: {
              id: variant.id,
              price: local.price,
              cost: local.cost,
              inventory_management: 'shopify'
            }
          });
          await sleep(100);
          
          await shopifyClient.post('/inventory_levels/set.json', {
            location_id: locationId,
            inventory_item_id: variant.inventory_item_id,
            available: local.inventory_quantity
          });
        } catch (err) {
          console.error('❌ Variant update failed:', err.response?.data || err.message);
        }
      }
    } else {
      // Create new product
      const res = await shopifyClient.post('/products.json', payload);
      shopProduct = res.data.product;
    }

    logAction({
      action: existingId ? 'updateProduct' : 'createProduct',
      id: shopProduct.id,
      sku: primarySku,
      title: payload.product.title,
      metafieldsCount: metafields.length,
      variantsCount: variantObjs.length,
      optionSwapped: needsOptionSwap,
      matchMethod: matchMethod
    });

    return { success: true, product: shopProduct };
    
  } catch (err) {
    // Enhanced error logging with Shopify response details
    const errorDetails = err.response?.data?.errors || err.response?.data || err.message;
    const errorMessage = typeof errorDetails === 'object' ? JSON.stringify(errorDetails) : errorDetails;
    
    logLive.error(payload.product.title, primarySku, `${err.response?.status || 'Unknown'}: ${errorMessage}`);
    
    // Handle rate limiting specifically
    if (err.response?.status === 429) {
      console.log(`   ⏰ RATE LIMIT HIT - Consider:`);
      console.log(`      • Increasing sleep time between requests`);
      console.log(`      • Running during off-peak hours (2-6 AM)`);
      console.log(`      • Using GraphQL bulk operations for better limits`);
      console.log(`      • Resume from this point: START_FROM_INDEX=[current_index + 1]`);
      
      // Log rate limit details
      const retryAfter = err.response?.headers['retry-after'];
      if (retryAfter) {
        console.log(`      • Retry after: ${retryAfter} seconds`);
      }
    }
    
    // Log specific validation errors if available
    if (err.response?.status === 422 && err.response?.data?.errors) {
      console.log(`   🔍 Shopify Validation Errors:`);
      if (typeof err.response.data.errors === 'object') {
        Object.entries(err.response.data.errors).forEach(([field, errors]) => {
          if (Array.isArray(errors)) {
            errors.forEach(error => console.log(`      • ${field}: ${error}`));
          } else {
            console.log(`      • ${field}: ${errors}`);
          }
        });
      } else {
        console.log(`      • ${err.response.data.errors}`);
      }
    }
    
    logError({
      action: 'syncError',
      sku: primarySku,
      title: payload.product.title,
      error: errorMessage,
      statusCode: err.response?.status,
      metafieldsCount: metafields.length,
      shopifyErrors: err.response?.data?.errors,
      retryAfter: err.response?.headers['retry-after'],
      canRetry: err.response?.status === 429 || err.response?.status >= 500
    });
    return { success: false, error: errorMessage };
  }
}

// ========================================================================
// Main Execution
// ========================================================================

(async () => {
  try {
    console.log('🚀 Starting Enhanced Amrod → Shopify Sync v2.0\n');
    
    // Initialize
    await testAuth();
    const token = await getAmrodToken();
    
    // Fetch all data
    console.log('\n📊 Fetching data from APIs...');
    const [products, stock, prices, brandings, existingMaps] = await Promise.all([
      fetchProducts(token),
      fetchStock(token),
      fetchPrices(token),
      fetchInclusiveBranding(token),
      fetchExistingMaps()
    ]);
    
    const locationId = await fetchLocationId();

    // Build price map
    const priceMap = new Map();
    prices.forEach(p => {
      const sku = (p.fullCode || p.FullCode || '').toLowerCase();
      if (!sku) return;
      const basePrice = parseFloat(p.price) || 0;
      const promoPrice = parseFloat(p.promoPrice ?? p.PromoPrice ?? 0) || 0;
      const finalPrice = promoPrice > 0 ? promoPrice : basePrice;
      priceMap.set(sku, finalPrice);
    });
    
    brandings.forEach(b => {
      const sku = (b.fullCode || b.FullCode || '').toLowerCase();
      const p = parseFloat(b.price) || 0;
      if (sku && p > 0) priceMap.set(sku, p);
    });

    // Build stock map
    const stockMap = new Map();
    stock.forEach(s => {
      const sku = (s.fullCode || s.FullCode || '').toLowerCase();
      if (!sku) return;
      stockMap.set(sku, parseFloat(s.stock || s.Stock) || 0);
    });

    // Group products by parent
    const grouped = groupByParent(products);
    const total = grouped.size;

    console.log(`\n📋 SYNC SUMMARY:`);
    console.log(`   • Products to process: ${total}`);
    console.log(`   • Stock entries loaded: ${stock.length}`);
    console.log(`   • Price entries loaded: ${prices.length}`);
    console.log(`   • Existing SKUs in Shopify: ${existingMaps.skuMap.size}`);
    console.log(`   • Existing handles in Shopify: ${existingMaps.handleMap.size}`);
    console.log(`   • Starting from index: ${START_IDX}`);
    console.log(`   • DRY RUN: ${IS_DRY_RUN ? '✅ ENABLED (no changes will be made)' : '❌ DISABLED (changes will be made)'}`);
    console.log(`   • Price markup: ${((MARKUP - 1) * 100).toFixed(1)}%`);
    console.log(`\n${'='.repeat(80)}`);
    console.log('🏃 PROCESSING PRODUCTS:\n');

    // Process products
    let idx = 0;
    let processed = 0;
    let successful = 0;
    let failed = 0;
    let skipped = 0;
    let smartSkipped = 0; // Products skipped due to no changes

    for (const [parentCode, variants] of grouped) {
      idx++;
      if (idx < START_IDX) continue; // Skip until start index
      
      const parent = variants[0]._parent;
      console.log(`\n▶ Processing ${idx}/${total} Parent SKU=${parentCode} (${variants.length} variants)`);
      console.log(`  Title: "${parent.productName || parent.description || 'Untitled'}"`);

      // Validate product
      if (!parent.productName && !parent.description) {
        logLive.skip('No product name or description', 'Unknown Product', parentCode);
        skipped++;
        processed++;
        continue;
      }

      if (variants.length === 0) {
        logLive.skip('No variants', parent.productName || 'Unknown', parentCode);
        skipped++;
        processed++;
        continue;
      }

      // Sync the product
      const result = await syncProduct(parentCode, variants, priceMap, stockMap, existingMaps, locationId);
      
      if (result.success) {
        if (result.skipped) {
          smartSkipped++;
        } else {
          successful++;
        }
      } else {
        failed++;
      }
      
      processed++;

      // Show progress every 25 products or at the end
      if (processed % 25 === 0 || idx === total) {
        console.log(`\n${'─'.repeat(50)}`);
        console.log(`📊 Progress: ${processed}/${total - (START_IDX - 1)} - ✅${successful} 🔄${smartSkipped} ❌${failed} ⏭️${skipped}`);
        console.log(`${'─'.repeat(50)}`);
      }

      await sleep(sleep.ms);
    }

    // Final results
    console.log(`\n${'='.repeat(80)}`);
    console.log('🎯 FINAL RESULTS:');
    console.log(`   ✅ Successful: ${successful}`);
    console.log(`   ❌ Failed: ${failed}`);
    console.log(`   ⏭️  Skipped: ${skipped}`);
    console.log(`   📊 Total Processed: ${processed}/${total - (START_IDX - 1)}`);
    
    const successRate = processed > 0 ? Math.round((successful / processed) * 100) : 0;
    console.log(`   🎯 Success Rate: ${successRate}%`);
    
    if (IS_DRY_RUN) {
      console.log('\n🧪 DRY_RUN was ENABLED - No actual changes were made to Shopify');
      console.log('   Set DRY_RUN=false in .env to perform real sync');
    } else {
      console.log('\n✅ LIVE SYNC COMPLETED - Changes have been made to Shopify');
    }
    
    console.log(`\n📄 Check logs for details:`);
    console.log(`   • Actions: ${ACTION_LOG}`);
    console.log(`   • Errors: ${ERROR_LOG}`);
    console.log(`${'='.repeat(80)}\n`);

  } catch (err) {
    console.error('\n💥 FATAL ERROR:', err.message);
    console.error('Stack trace:', err.stack);
    logError({ action: 'fatal', error: err.message, stack: err.stack });
    process.exit(1);
  }
})();
