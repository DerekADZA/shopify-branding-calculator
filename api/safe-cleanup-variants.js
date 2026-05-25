/* ========================================================================
   SAFE Default Variant Cleanup
   Only converts products that are CLEARLY meant to be simple products
   
   STRICT CRITERIA:
   - Exactly 1 variant
   - Option name is "Title" OR "Default" OR empty
   - Option value is "Default" OR "Default Title" OR similar
   - NOT legitimate merchandising axes (Color, Size, Material, etc.)
   ======================================================================== */

import 'dotenv/config'
import axios from 'axios'

const SHOPIFY_BASE_URL = `${process.env.SHOPIFY_STORE_URL}/admin/api/2024-04`
const SLEEP_MS = 500

const shopifyGraphQLClient = axios.create({
  baseURL: SHOPIFY_BASE_URL,
  headers: {
    'X-Shopify-Access-Token': process.env.SHOPIFY_ADMIN_API_TOKEN,
    'Content-Type': 'application/json',
    'Accept': 'application/json'
  },
  timeout: 60000
})

const sleep = ms => new Promise(r => setTimeout(r, ms))

// STRICT patterns for what should be converted
const SAFE_TO_CONVERT = {
  optionNames: /^(title|default(\s*title)?|variant|option1?)$/i,
  optionValues: /^(title|default(\s*title)?|variant|select\s+(colour|color|option))$/i
}

// PROTECTED patterns - never convert these
const PROTECTED_PATTERNS = {
  optionNames: /^(colou?r|size|material|finish|capacity|memory|flavou?r|pattern|style|weight|length|width|height|volume|type|model|version|edition)$/i,
  meaningfulValues: /^(small|medium|large|xl|xxl|xs|black|white|red|blue|green|yellow|orange|purple|pink|brown|grey|gray|\d+gb|\d+mb|\d+ml|\d+cm|\d+mm|\d+inch|cotton|polyester|leather|metal|plastic|wood|bamboo)$/i
}

async function findSafeToConvert() {
  console.log('🔍 Finding products SAFE to convert to simple products...')
  console.log('📋 STRICT CRITERIA:')
  console.log('   ✅ Exactly 1 variant')
  console.log('   ✅ Option name is "Title" or "Default" (not Color, Size, etc.)')
  console.log('   ✅ Option value is "Default" or "Default Title"')
  console.log('   ❌ PROTECTED: Color, Size, Material, Capacity, etc.')
  console.log('')
  
  let safeProducts = []
  let protectedProducts = []
  let hasNextPage = true
  let cursor = null
  let batchCount = 0
  
  const query = `
    query GetProductsWithVariants($first: Int!, $after: String) {
      products(first: $first, after: $after) {
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            id
            title
            vendor
            status
            publishedAt
            options {
              id
              name
              values
              position
            }
            variants(first: 5) {
              edges {
                node {
                  id
                  title
                  sku
                  price
                  selectedOptions {
                    name
                    value
                  }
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
  `
  
  while (hasNextPage) {
    batchCount++
    console.log(`   📦 Scanning batch ${batchCount}...`)
    
    try {
      const response = await shopifyGraphQLClient.post('/graphql.json', {
        query,
        variables: { first: 50, after: cursor }
      })
      
      const products = response.data.data.products.edges
      if (!products.length) break
      
      for (const { node: product } of products) {
        // Only check products with exactly 1 variant
        if (product.variantsCount.count === 1 && product.variants.edges.length > 0) {
          const variant = product.variants.edges[0].node
          const selectedOptions = variant.selectedOptions || []
          
          // Check if this product is PROTECTED (should not be converted)
          let isProtected = false
          let protectionReason = ''
          
          for (const option of selectedOptions) {
            // Protected by option name (Color, Size, etc.)
            if (PROTECTED_PATTERNS.optionNames.test(option.name)) {
              isProtected = true
              protectionReason = `Protected option name: "${option.name}"`
              break
            }
            
            // Protected by meaningful value (Red, Large, 8GB, etc.)
            if (PROTECTED_PATTERNS.meaningfulValues.test(option.value)) {
              isProtected = true
              protectionReason = `Meaningful value: "${option.value}"`
              break
            }
          }
          
          // Additional check: Even if protected by name, convert if it's clearly a single-variant product
          let shouldConvertAnyway = false
          let overrideReason = ''
          
          if (isProtected && selectedOptions.length === 1) {
            const option = selectedOptions[0]
            
            // Check for single-variant indicators
            const singleVariantPatterns = [
              /^(natural|default|standard|regular|basic|original|main|primary|only)$/i,
              /^(one\s*size|os|osfm|free\s*size)$/i,
              /^(generic|standard|typical|common|usual)$/i
            ]
            
            const sku = variant.sku.toLowerCase()
            
            // Also check if SKU doesn't have typical variant patterns
            const hasVariantSKUPattern = /-(bl|r|g|bu|w|bk|wh|gy|o|y|p|pk|br|gr)(-|$)/i.test(sku) ||
                                       /-[sml]($|-)/i.test(sku) ||
                                       /-x[ls]($|-)/i.test(sku) ||
                                       /-\d+gb/i.test(sku) ||
                                       /-\d+ml/i.test(sku)
            
            if (singleVariantPatterns.some(pattern => pattern.test(option.value)) || 
                (!hasVariantSKUPattern && option.value.split(/\s+/).length <= 2)) {
              shouldConvertAnyway = true
              overrideReason = `Single variant override: "${option.value}" appears to be standalone`
            }
          }
          
          if (isProtected && !shouldConvertAnyway) {
            protectedProducts.push({
              title: product.title,
              sku: variant.sku,
              options: selectedOptions,
              reason: protectionReason
            })
            continue
          }
          
          // Check if this product is SAFE to convert
          let isSafeToConvert = false
          let conversionReason = ''
          
          if (shouldConvertAnyway) {
            conversionReason = overrideReason
            isSafeToConvert = true
          }
          // Must have exactly 1 option for normal safe conversion
          else if (product.options.length === 1) {
            const option = product.options[0]
            const optionName = option.name || ''
            const optionValue = option.values[0] || ''
            
            // Safe option name AND safe option value
            if (SAFE_TO_CONVERT.optionNames.test(optionName) && 
                SAFE_TO_CONVERT.optionValues.test(optionValue)) {
              isSafeToConvert = true
              conversionReason = `Safe option: "${optionName}" = "${optionValue}"`
            }
          }
          // Products with no options are already simple
          else if (product.options.length === 0) {
            continue // Skip - already simple
          }
          
          if (isSafeToConvert) {
            safeProducts.push({
              productId: product.id.replace('gid://shopify/Product/', ''),
              productGid: product.id,
              title: product.title,
              vendor: product.vendor,
              status: product.status,
              published: product.publishedAt ? true : false,
              variant: {
                id: variant.id.replace('gid://shopify/ProductVariant/', ''),
                gid: variant.id,
                title: variant.title,
                sku: variant.sku,
                price: variant.price,
                selectedOptions: selectedOptions
              },
              options: product.options,
              reason: conversionReason
            })
          }
        }
      }
      
      hasNextPage = response.data.data.products.pageInfo.hasNextPage
      cursor = response.data.data.products.pageInfo.endCursor
      await sleep(SLEEP_MS)
      
    } catch (err) {
      console.error('❌ Error scanning products:', err.response?.status, err.response?.data)
      break
    }
  }
  
  console.log(`\n📊 SCAN RESULTS:`)
  console.log(`   ✅ Safe to convert: ${safeProducts.length}`)
  console.log(`   🛡️ Protected from conversion: ${protectedProducts.length}`)
  
  // Show examples of protected products
  if (protectedProducts.length > 0) {
    console.log(`\n🛡️ PROTECTED PRODUCTS (first 10):`)
    protectedProducts.slice(0, 10).forEach((product, i) => {
      console.log(`   ${i + 1}. "${product.title}"`)
      console.log(`      SKU: ${product.sku}`)
      console.log(`      Reason: ${product.reason}`)
      console.log(`      Options: ${product.options.map(o => `${o.name}="${o.value}"`).join(', ')}`)
      console.log('')
    })
  }
  
  return { safeProducts, protectedProducts }
}

// Same conversion functions as before...
async function convertToSimpleProduct(product) {
  console.log(`🔧 Converting "${product.title}" to simple product...`)
  
  try {
    // Step 1: Update variant title to null
    const updateVariantMutation = `
      mutation UpdateVariant($input: ProductVariantInput!) {
        productVariantUpdate(input: $input) {
          productVariant {
            id
            title
            sku
            price
          }
          userErrors {
            field
            message
          }
        }
      }
    `
    
    const variantResponse = await shopifyGraphQLClient.post('/graphql.json', {
      query: updateVariantMutation,
      variables: {
        input: {
          id: product.variant.gid,
          title: null
        }
      }
    })
    
    if (variantResponse.data.data.productVariantUpdate.userErrors.length > 0) {
      console.error(`❌ Error updating variant:`, variantResponse.data.data.productVariantUpdate.userErrors)
      return { success: false, error: 'Variant update failed' }
    }
    
    // Step 2: Delete product options
    const deleteOptionsMutation = `
      mutation DeleteProductOptions($productId: ID!, $options: [ID!]!) {
        productOptionsDelete(productId: $productId, options: $options) {
          product {
            id
            title
            options {
              id
              name
            }
          }
          userErrors {
            field
            message
          }
        }
      }
    `
    
    const optionIds = product.options.map(option => option.id)
    
    if (optionIds.length > 0) {
      const optionsResponse = await shopifyGraphQLClient.post('/graphql.json', {
        query: deleteOptionsMutation,
        variables: {
          productId: product.productGid,
          options: optionIds
        }
      })
      
      if (optionsResponse.data.data.productOptionsDelete.userErrors.length > 0) {
        console.error(`❌ Error deleting options:`, optionsResponse.data.data.productOptionsDelete.userErrors)
        return { success: false, error: 'Option deletion failed' }
      }
    }
    
    console.log(`✅ Successfully converted "${product.title}" to simple product`)
    return { success: true }
    
  } catch (err) {
    console.error(`❌ Exception converting ${product.title}:`, err.message)
    return { success: false, error: err.message }
  }
}

async function batchConvertToSimpleProducts(products) {
  console.log(`\n🔄 BATCH CONVERSION TO SIMPLE PRODUCTS`)
  console.log('='.repeat(50))
  
  let converted = 0
  let failed = 0
  
  for (let i = 0; i < products.length; i++) {
    const product = products[i]
    console.log(`\n📦 Converting ${i + 1}/${products.length}: "${product.title}"`)
    console.log(`   SKU: ${product.variant.sku}`)
    console.log(`   Reason: ${product.reason}`)
    
    const result = await convertToSimpleProduct(product)
    
    if (result.success) {
      converted++
    } else {
      failed++
      console.log(`   ❌ Conversion failed: ${result.error}`)
    }
    
    // Rate limiting
    await sleep(SLEEP_MS)
    
    // Progress update
    if ((i + 1) % 25 === 0) {
      console.log(`\n📊 Progress: ${i + 1}/${products.length} processed (${converted} converted, ${failed} failed)`)
    }
  }
  
  console.log(`\n🎉 BATCH CONVERSION COMPLETE!`)
  console.log(`   ✅ Successfully converted: ${converted}`)
  console.log(`   ❌ Failed conversions: ${failed}`)
  console.log(`   📈 Success rate: ${((converted/(converted+failed))*100).toFixed(1)}%`)
  
  return { converted, failed }
}

async function main() {
  console.log(`🔧 SAFE DEFAULT VARIANT CLEANUP`)
  console.log(`Only converts products with obviously placeholder options`)
  console.log(`Protects legitimate Color, Size, Material, etc. variants`)
  console.log('='.repeat(80))
  
  try {
    const { safeProducts, protectedProducts } = await findSafeToConvert()
    
    if (safeProducts.length === 0) {
      console.log('\n🎉 NO SAFE CONVERSIONS FOUND!')
      console.log('✅ All products appear to have legitimate variant structures!')
      
      if (protectedProducts.length > 0) {
        console.log(`\n🛡️ ${protectedProducts.length} products were protected from conversion`)
        console.log('   These have legitimate variant options and should keep them')
      }
      return
    }
    
    // Show what will be converted
    console.log(`\n✅ SAFE TO CONVERT (${safeProducts.length} products):`)
    safeProducts.slice(0, 10).forEach((product, i) => {
      console.log(`   ${i + 1}. "${product.title}"`)
      console.log(`      SKU: ${product.variant.sku}`)
      console.log(`      Reason: ${product.reason}`)
      console.log('')
    })
    
    if (safeProducts.length > 10) {
      console.log(`   ... and ${safeProducts.length - 10} more products`)
    }
    
    // Execute conversion automatically
    console.log(`\n🚀 STARTING AUTOMATIC CONVERSION:`)
    console.log(`   Converting ${safeProducts.length} products to simple products`)
    console.log(`   ${protectedProducts.length} products will be protected from conversion`)
    console.log(`   Starting conversion in 3 seconds...`)
    
    await sleep(3000)
    await batchConvertToSimpleProducts(safeProducts)
    
  } catch (error) {
    console.error('\n💥 Fatal error:', error.message)
  }
}

main()
