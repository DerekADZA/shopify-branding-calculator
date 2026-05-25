// services/amrodBrandingService.js
import axios from 'axios'

const AMROD_AUTH_URL = 'https://identity.amrod.co.za/VendorLogin'
const AMROD_BRANDING_URL = 'https://vendorapi.amrod.co.za/api/v1/BrandingPrices/'

// Cache for branding prices (update daily)
let brandingPricesCache = null
let cacheTimestamp = null
const CACHE_DURATION = 24 * 60 * 60 * 1000 // 24 hours

class AmrodBrandingService {
  constructor() {
    this.token = null
    this.tokenExpiry = null
  }

  // Get authentication token
  async getToken() {
    if (this.token && this.tokenExpiry && Date.now() < this.tokenExpiry) {
      return this.token
    }

    const { AMROD_EMAIL, AMROD_PASSWORD, AMROD_CUSTOMER_CODE } = process.env
    if (!AMROD_EMAIL || !AMROD_PASSWORD || !AMROD_CUSTOMER_CODE) {
      throw new Error('Missing Amrod credentials in environment variables')
    }

    try {
      console.log('🔐 Authenticating with Amrod...')
      const response = await axios.post(AMROD_AUTH_URL, {
        UserName: AMROD_EMAIL,
        Password: AMROD_PASSWORD,
        CustomerCode: AMROD_CUSTOMER_CODE
      })

      this.token = response.data.token || response.data.access_token
      if (!this.token) {
        throw new Error('No token returned from Amrod authentication')
      }

      // Set token expiry (assume 1 hour if not provided)
      this.tokenExpiry = Date.now() + (60 * 60 * 1000)
      console.log('✅ Amrod authentication successful')
      
      return this.token
    } catch (error) {
      console.error('❌ Amrod authentication failed:', error.response?.data || error.message)
      throw new Error('Failed to authenticate with Amrod API')
    }
  }

  // Fetch branding prices from Amrod
  async fetchBrandingPrices() {
    // Check cache first
    if (brandingPricesCache && cacheTimestamp && (Date.now() - cacheTimestamp) < CACHE_DURATION) {
      console.log('📦 Using cached branding prices')
      return brandingPricesCache
    }

    try {
      console.log('🔍 Fetching fresh branding prices from Amrod...')
      const token = await this.getToken()
      
      const response = await axios.get(AMROD_BRANDING_URL, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json',
          'Content-Type': 'application/json'
        },
        timeout: 30000
      })

      brandingPricesCache = response.data
      cacheTimestamp = Date.now()
      
      console.log(`✅ Successfully fetched ${response.data.length} branding price records`)
      return response.data
    } catch (error) {
      console.error('❌ Failed to fetch branding prices:', error.response?.status, error.response?.statusText)
      
      // If we have cached data, use it as fallback
      if (brandingPricesCache) {
        console.log('⚠️ Using stale cached data as fallback')
        return brandingPricesCache
      }
      
      throw new Error('Failed to fetch branding prices from Amrod API')
    }
  }

  // Build branding lookup map for quick access
  buildBrandingMap(brandingPrices) {
    const brandingMap = new Map()
    
    for (const brandingGroup of brandingPrices) {
      const { brandingCode, brandingMethod, data } = brandingGroup
      
      // Create lookup key
      const methodKey = this.normalizeMethodName(brandingMethod)
      
      if (!brandingMap.has(methodKey)) {
        brandingMap.set(methodKey, new Map())
      }
      
      const methodMap = brandingMap.get(methodKey)
      
      // Store pricing data by branding code
      methodMap.set(brandingCode, {
        brandingCode,
        brandingMethod,
        priceBreaks: data.map(priceBreak => ({
          printCode: priceBreak.printCode,
          minQuantity: priceBreak.minQuantity,
          maxQuantity: priceBreak.maxQuantity === -1 ? Infinity : priceBreak.maxQuantity,
          numberOfColours: priceBreak.numberOfColours,
          setup: priceBreak.setup,
          price: priceBreak.price
        }))
      })
    }
    
    console.log(`📊 Built branding map with ${brandingMap.size} methods`)
    return brandingMap
  }

  // Normalize method names for consistent lookup
  normalizeMethodName(method) {
    const methodMap = {
      'Embroidery': 'embroidery',
      'Screenprint': 'screen_print',
      'Screen Print': 'screen_print',
      'Digital Transfer': 'digital_transfer',
      'Digital Direct': 'digital_direct',
      'Direct to Product': 'direct_to_product',
      'Laser Engraving': 'laser_engraving',
      'Pad Printing': 'pad_printing',
      'Digital': 'digital_print',
      'Foiling': 'foiling',
      'Debossing': 'debossing',
      'Sublimation': 'sublimation',
      'Heat Press': 'heat_press',
      'Digital Display': 'digital_display',
      'Belly Band': 'belly_band',
      'Silicone Transfer': 'silicone_transfer',
      'Custom Products': 'custom_products'
    }
    
    return methodMap[method] || method.toLowerCase().replace(/\s+/g, '_')
  }

  // Find best branding code for a product based on metafields or defaults
  getBrandingCodeForProduct(productMetafields, position, method) {
    // Try to get specific branding codes from product metafields first
    const brandingCodes = this.extractBrandingCodesFromMetafields(productMetafields)
    
    if (brandingCodes && brandingCodes[position] && brandingCodes[position][method]) {
      return brandingCodes[position][method]
    }
    
    // Fallback to common branding codes based on method and position
    return this.getDefaultBrandingCode(method, position)
  }

  // Extract branding codes from product metafields
  extractBrandingCodesFromMetafields(metafields) {
    if (!metafields) return null
    
    const brandingCodesField = metafields.find(field => field.key === 'branding_codes')
    if (brandingCodesField) {
      try {
        return JSON.parse(brandingCodesField.value)
      } catch (e) {
        console.error('Error parsing branding codes metafield:', e)
      }
    }
    
    return null
  }

  // Get default branding codes based on method and position
  getDefaultBrandingCode(method, position) {
    const defaultCodes = {
      'embroidery': {
        'Front': 'EMB-A',
        'Chest': 'EMB-A', 
        'Left Chest': 'EMB-A',
        'Right Chest': 'EMB-A',
        'Sleeve': 'EM-OTHER',
        'Cap Front': 'EM-CAPFRONT',
        'Cap Side': 'EM-CAPSIDE',
        'Cap Back': 'EM-CAPBACK',
        'Default': 'EMB-A'
      },
      'screen_print': {
        'Front': 'SA',
        'Back': 'SB',
        'Chest': 'SC',
        'Default': 'SA'
      },
      'digital_transfer': {
        'Default': 'DTC-T1'
      },
      'digital_direct': {
        'Default': 'DDT-A'
      },
      'direct_to_product': {
        'Default': 'DP-A'
      },
      'laser_engraving': {
        'Default': 'LA'
      },
      'pad_printing': {
        'Default': 'PA'
      },
      'digital_print': {
        'Default': 'DA'
      }
    }
    
    const methodCodes = defaultCodes[method]
    if (!methodCodes) return null
    
    return methodCodes[position] || methodCodes['Default']
  }

  // Calculate pricing for specific branding selection
  calculateBrandingPrice(brandingMap, method, brandingCode, quantity, colors) {
    const methodKey = this.normalizeMethodName(method)
    const methodMap = brandingMap.get(methodKey)
    
    if (!methodMap) {
      console.warn(`No pricing found for method: ${method}`)
      return null
    }
    
    const brandingData = methodMap.get(brandingCode)
    if (!brandingData) {
      console.warn(`No pricing found for branding code: ${brandingCode}`)
      return null
    }
    
    // Find the right price break for the quantity
    const priceBreak = brandingData.priceBreaks.find(pb => 
      quantity >= pb.minQuantity && quantity <= pb.maxQuantity
    )
    
    if (!priceBreak) {
      console.warn(`No price break found for quantity: ${quantity}`)
      return null
    }
    
    // Handle color pricing
    let effectiveColors = colors
    if (priceBreak.numberOfColours === -1) {
      // Full color - colors don't matter for pricing
      effectiveColors = 1
    } else if (priceBreak.numberOfColours === -2) {
      // Per color pricing
      effectiveColors = colors
    } else if (priceBreak.numberOfColours > 0) {
      // Fixed number of colors
      effectiveColors = priceBreak.numberOfColours
    }
    
    return {
      brandingCode,
      brandingMethod: brandingData.brandingMethod,
      printCode: priceBreak.printCode,
      setup: priceBreak.setup,
      pricePerItem: priceBreak.price,
      colors: effectiveColors,
      quantity: quantity,
      totalSetup: priceBreak.setup,
      totalItemCost: priceBreak.price * quantity,
      totalCost: priceBreak.setup + (priceBreak.price * quantity)
    }
  }

  // Get available branding methods for a product
  async getAvailableBrandingMethods(productMetafields) {
    try {
      const brandingPrices = await this.fetchBrandingPrices()
      const brandingMap = this.buildBrandingMap(brandingPrices)
      
      // Get methods from metafields if available
      const metafieldMethods = this.extractBrandingMethodsFromMetafields(productMetafields)
      
      if (metafieldMethods && metafieldMethods.length > 0) {
        return metafieldMethods.map(method => ({
          id: this.normalizeMethodName(method),
          name: method,
          available: true
        }))
      }
      
      // Return common methods as fallback
      return [
        { id: 'embroidery', name: 'Embroidery', available: true },
        { id: 'screen_print', name: 'Screen Print', available: true },
        { id: 'digital_transfer', name: 'Digital Transfer', available: true },
        { id: 'digital_direct', name: 'Digital Direct', available: true },
        { id: 'pad_printing', name: 'Pad Printing', available: true }
      ]
    } catch (error) {
      console.error('Error getting branding methods:', error)
      // Return fallback methods
      return [
        { id: 'embroidery', name: 'Embroidery', available: true },
        { id: 'screen_print', name: 'Screen Print', available: true },
        { id: 'digital_print', name: 'Digital Print', available: true }
      ]
    }
  }

  // Extract branding methods from metafields
  extractBrandingMethodsFromMetafields(metafields) {
    if (!metafields) return null
    
    const methodsField = metafields.find(field => field.key === 'branding_methods')
    if (methodsField) {
      try {
        return JSON.parse(methodsField.value)
      } catch (e) {
        console.error('Error parsing branding methods metafield:', e)
      }
    }
    
    return null
  }

  // Get color limits for a branding method
  getColorLimitsForMethod(method) {
    const colorLimits = {
      'embroidery': 6,
      'screen_print': 6,
      'digital_transfer': 1,
      'digital_direct': 1,
      'direct_to_product': 1,
      'laser_engraving': 1,
      'pad_printing': 4,
      'digital_print': 1,
      'foiling': 1,
      'debossing': 1,
      'sublimation': 1,
      'heat_press': 1,
      'digital_display': 1,
      'belly_band': 1,
      'silicone_transfer': 1
    }
    
    return colorLimits[method] || 1
  }
}

// Export singleton instance - FIXED
const amrodBrandingService = new AmrodBrandingService()
export { amrodBrandingService }
export default AmrodBrandingService