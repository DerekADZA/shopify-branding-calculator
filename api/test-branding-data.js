// test-branding-data.js
// — quick diagnostic to confirm Amrod branding metafields exist in Shopify —

import 'dotenv/config';
import axios from 'axios';

// ── CONFIG ────────────────────────────────────────────────────────────────────
const AMROD_BASE_URL   = 'https://vendorapi.amrod.co.za';
const AMROD_AUTH_URL   = 'https://identity.amrod.co.za/VendorLogin';
const SHOP_API_VERSION = process.env.SHOPIFY_API_VERSION || '2025-07';

if (!process.env.SHOPIFY_ADMIN_API_TOKEN || !process.env.SHOPIFY_STORE_URL) {
  console.error('❌ Missing SHOPIFY_STORE_URL or SHOPIFY_ADMIN_API_TOKEN in .env');
  process.exit(1);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── CLIENTS ───────────────────────────────────────────────────────────────────
const shopifyGraphQL = axios.create({
  baseURL : `${process.env.SHOPIFY_STORE_URL}/admin/api/${SHOP_API_VERSION}`,
  headers : {
    'X-Shopify-Access-Token': process.env.SHOPIFY_ADMIN_API_TOKEN,
    'Content-Type'          : 'application/json',
    Accept                  : 'application/json'
  },
  timeout : 30_000
});

// ── AMROD AUTH ────────────────────────────────────────────────────────────────
async function getAmrodToken () {
  const { AMROD_EMAIL, AMROD_PASSWORD, AMROD_CUSTOMER_CODE } = process.env;
  if (!AMROD_EMAIL || !AMROD_PASSWORD || !AMROD_CUSTOMER_CODE) {
    throw new Error('Missing AMROD_EMAIL / AMROD_PASSWORD / AMROD_CUSTOMER_CODE in .env');
  }

  const res = await axios.post(AMROD_AUTH_URL, {
    UserName    : AMROD_EMAIL,
    Password    : AMROD_PASSWORD,
    CustomerCode: AMROD_CUSTOMER_CODE
  });

  return res.data.token || res.data.access_token;
}

// ── MAIN SCAN ─────────────────────────────────────────────────────────────────
async function scanShopifyBranding () {
  console.log('🔍 Scanning Shopify products for Amrod branding metafields…');

  let products      = [];
  let cursor        = null;
  let hasNextPage   = true;
  const MAX_PAGES   = 20;          // 20 × 50 = 1000 products
  let pagesFetched  = 0;

  while (hasNextPage && pagesFetched < MAX_PAGES) {
    const query = /* GraphQL */ `
      query GetProducts($first: Int!, $after: String) {
        products(first: $first, after: $after) {
          pageInfo { hasNextPage endCursor }
          edges {
            node {
              id title handle vendor
              metafields(first: 50) {
                edges { node { namespace key value } }
              }
            }
          }
        }
      }
    `;

    const { data, errors } = await shopifyGraphQL.post('/graphql.json', {
      query,
      variables: { first: 50, after: cursor }
    }).then(r => r.data);

    if (errors) { throw new Error(JSON.stringify(errors)); }

    const batch = data.products.edges.map(e => e.node);
    products.push(...batch);

    hasNextPage  = data.products.pageInfo.hasNextPage;
    cursor       = data.products.pageInfo.endCursor;
    pagesFetched++;

    console.log(`   • Page ${pagesFetched}: ${products.length} products scanned`);
    await sleep(100);
  }

  // ── Analyse branding metafields ──
  let brandedCount   = 0;
  const samples      = [];

  for (const p of products) {
    const metafields = p.metafields.edges.map(e => e.node);
    const brandingMF = metafields.filter(m =>
      m.namespace === 'amrod' &&
      (m.key.includes('branding') || m.key.includes('logo24') || m.key.includes('inclusive'))
    );

    if (brandingMF.length) {
      brandedCount++;
      if (samples.length < 3) {
        samples.push({
          title : p.title,
          id    : p.id.replace('gid://shopify/Product/', ''),
          vendor: p.vendor,
          fields: brandingMF.map(m => `${m.key}: ${String(m.value).slice(0, 80)}…`)
        });
      }
    }
  }

  console.log(`\n✅ ${brandedCount}/${products.length} products contain Amrod branding data`);

  if (!brandedCount) return false;

  console.log('\n📋 Sample branding records:');
  samples.forEach((s, i) => {
    console.log(`\n${i + 1}. ${s.title} (${s.vendor}) – ID ${s.id}`);
    s.fields.forEach(f => console.log(`   • ${f}`));
  });

  return true;
}

// ── OPTIONAL AMROD SANITY CHECK ───────────────────────────────────────────────
async function testAmrodConnection () {
  console.log('\n🔍 Contacting Amrod to confirm branding data availability…');
  const token = await getAmrodToken();
  const url   = `${AMROD_BASE_URL}/api/v1/Products/GetProductsAndBranding`;

  const { data } = await axios.get(url, {
    headers: { Authorization: `Bearer ${token}` }, timeout: 60_000
  });

  const brandingProducts = data.filter(p =>
    (p.brandings?.length || 0) > 0 ||
    (p.inclusiveBranding?.length || 0) > 0 ||
    p.logo24Branding
  );

  console.log(`🎨 ${brandingProducts.length}/${data.length} Amrod products carry branding info`);
}

// ── RUN ───────────────────────────────────────────────────────────────────────
(async () => {
  try {
    const ok = await scanShopifyBranding();
    if (!ok) {
      console.log('\n❌ Branding metafields not found – running Amrod check for clues.');
      await testAmrodConnection();
    } else {
      console.log('\n🎉 Script finished – branding data confirmed in Shopify.');
    }
    process.exit(ok ? 0 : 1);
  } catch (err) {
    console.error('💥 Fatal:', err.message);
    process.exit(1);
  }
})();
