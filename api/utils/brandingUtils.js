// utils/brandingUtils.js - Enhanced with Amrod API integration
import { amrodBrandingService } from '../services/amrodBrandingService.js'

export function extractBrandingFromMetafields(metafields) {
  const branding = {
    positions: [],
    methods: [],
    hasLogo24: false,
    printSizes: [],
    inclusiveBranding: [],
    requiredPositions: [],
    noCoBrandingPositions: [],
    brandingCodes: null
  }

  if (!metafields) return branding

  for (const metafield of metafields) {
    try {
      switch (metafield.key) {
        case 'branding_positions':
          branding.positions = JSON.parse(metafield.value || '[]')
          break
        case 'branding_methods':
          branding.methods = JSON.parse(metafield.value || '[]')
          break
        case 'branding_codes':
          branding.brandingCodes = JSON.parse(metafield.value || '{}')
          break
        case 'is_logo24':
          branding.hasLogo24 = metafield.value === 'true'
          break
        case 'print_sizes':
          branding.printSizes = JSON.parse(metafield.value || '[]')
          break
        case 'inclusive_branding':
          branding.inclusiveBranding = JSON.parse(metafield.value || '[]')
          break
        case 'required_branding_positions':
          branding.requiredPositions = JSON.parse(metafield.value || '[]')
          break
        case 'no_co_branding_positions':
          branding.noCoBrandingPositions = JSON.parse(metafield.value || '[]')
          break
      }
    } catch (e) {
      console.error(`Error parsing metafield ${metafield.key}:`, e)
    }
  }

  return branding
}

export async function calculateBrandingCostsWithAmrod(quantity, brandingSelections, productMetafields = null) {
  try {
    console.log('💰 Calculating branding costs with Amrod pricing...')
    
    // Fetch branding prices and build map
    const brandingPrices = await amrodBrandingService.fetchBrandingPrices()
    const brandingMap = amrodBrandingService.buildBrandingMap(brandingPrices)
    
    let totalSetupFees = 0
    let totalBrandingCost = 0
    const breakdown = []

    for (const selection of brandingSelections) {
      try {
        // Get the appropriate branding code for this product/position/method
        const brandingCode = amrodBrandingService.getBrandingCodeForProduct(
          productMetafields,
          selection.position,
          selection.method
        )

        if (!brandingCode) {
          console.warn(`No branding code found for ${selection.position} - ${selection.method}`)
          // Fallback to legacy calculation
          const legacyPricing = calculateLegacyBrandingCosts(quantity, [selection])
          totalSetupFees += legacyPricing.setupFees
          totalBrandingCost += legacyPricing.brandingCost
          breakdown.push(...legacyPricing.breakdown)
          continue
        }

        // Calculate pricing using Amrod data
        const pricing = amrodBrandingService.calculateBrandingPrice(
          brandingMap,
          selection.method,
          brandingCode,
          quantity,
          selection.colors || 1
        )

        if (!pricing) {
          console.warn(`No pricing found for ${brandingCode} - falling back to legacy pricing`)
          // Fallback to legacy calculation
          const legacyPricing = calculateLegacyBrandingCosts(quantity, [selection])
          totalSetupFees += legacyPricing.setupFees
          totalBrandingCost += legacyPricing.brandingCost
          breakdown.push(...legacyPricing.breakdown)
          continue
        }

        totalSetupFees += pricing.totalSetup
        totalBrandingCost += pricing.totalItemCost

        breakdown.push({
          position: selection.position,
          method: pricing.brandingMethod,
          brandingCode: pricing.brandingCode,
          printCode: pricing.printCode,
          colors: pricing.colors,
          setupFee: pricing.totalSetup,
          costPerItem: pricing.pricePerItem,
          itemCost: pricing.totalItemCost,
          totalCost: pricing.totalCost,
          source: 'amrod'
        })

        console.log(`✅ ${selection.position}: ${pricing.brandingMethod} - R${pricing.totalCost.toFixed(2)}`)

      } catch (error) {
        console.error(`Error calculating pricing for ${selection.position}:`, error)
        // Fallback to legacy calculation for this item
        const legacyPricing = calculateLegacyBrandingCosts(quantity, [selection])
        totalSetupFees += legacyPricing.setupFees
        totalBrandingCost += legacyPricing.brandingCost
        breakdown.push(...legacyPricing.breakdown.map(item => ({ ...item, source: 'fallback' })))
      }
    }

    console.log(`💰 Total branding cost: R${(totalSetupFees + totalBrandingCost).toFixed(2)}`)

    return {
      setupFees: totalSetupFees,
      brandingCost: totalBrandingCost,
      breakdown: breakdown
    }

  } catch (error) {
    console.error('Error calculating branding costs with Amrod:', error)
    // Complete fallback to legacy system
    console.log('🔄 Falling back to legacy pricing system')
    return calculateLegacyBrandingCosts(quantity, brandingSelections)
  }
}

// Legacy branding cost calculation (fallback)
export function calculateLegacyBrandingCosts(quantity, brandingSelections) {
  let totalSetupFees = 0
  let totalBrandingCost = 0
  const breakdown = []

  for (const selection of brandingSelections) {
    let setupFee = 0
    let costPerItem = 0
    let methodName = 'Unknown Method'

    // Enhanced cost calculation based on method
    switch (selection.method) {
      case 'embroidery':
        setupFee = 85.00
        costPerItem = calculateEmbroideryPrice(selection.colors || 1, quantity)
        methodName = 'Embroidery'
        break
      case 'screen_print':
        setupFee = 75.00
        costPerItem = calculateScreenPrintPrice(selection.colors || 1, quantity)
        methodName = 'Screen Print'
        break
      case 'digital_print':
      case 'digital_transfer':
      case 'digital_direct':
        setupFee = 50.00
        costPerItem = calculateDigitalPrintPrice(quantity)
        methodName = 'Digital Print'
        break
      case 'vinyl':
      case 'pad_printing':
        setupFee = 30.00
        costPerItem = calculateVinylPrice(selection.colors || 1, quantity)
        methodName = 'Vinyl/Pad Print'
        break
      default:
        setupFee = 50.00
        costPerItem = 10.00
        methodName = selection.method || 'Custom Method'
    }

    const itemCost = costPerItem * quantity

    totalSetupFees += setupFee
    totalBrandingCost += itemCost

    breakdown.push({
      position: selection.position,
      method: methodName,
      brandingCode: 'LEGACY',
      colors: selection.colors || 1,
      setupFee: setupFee,
      costPerItem: costPerItem,
      itemCost: itemCost,
      totalCost: setupFee + itemCost,
      source: 'legacy'
    })
  }

  return {
    setupFees: totalSetupFees,
    brandingCost: totalBrandingCost,
    breakdown: breakdown
  }
}

// Enhanced pricing functions with quantity breaks (legacy)
function calculateEmbroideryPrice(colors, quantity) {
  const basePrice = 15.00
  const colorMultiplier = Math.min(colors, 6)
  let quantityDiscount = 1.0

  if (quantity >= 500) {
    quantityDiscount = 0.7
  } else if (quantity >= 250) {
    quantityDiscount = 0.8
  } else if (quantity >= 100) {
    quantityDiscount = 0.9
  }

  return basePrice * colorMultiplier * quantityDiscount
}

function calculateScreenPrintPrice(colors, quantity) {
  const basePrice = 8.00
  const colorMultiplier = Math.min(colors, 4)
  let quantityDiscount = 1.0

  if (quantity >= 500) {
    quantityDiscount = 0.6
  } else if (quantity >= 250) {
    quantityDiscount = 0.75
  } else if (quantity >= 100) {
    quantityDiscount = 0.85
  }

  return basePrice * colorMultiplier * quantityDiscount
}

function calculateDigitalPrintPrice(quantity) {
  const basePrice = 12.00
  let quantityDiscount = 1.0

  if (quantity >= 500) {
    quantityDiscount = 0.75
  } else if (quantity >= 250) {
    quantityDiscount = 0.85
  } else if (quantity >= 100) {
    quantityDiscount = 0.9
  }

  return basePrice * quantityDiscount
}

function calculateVinylPrice(colors, quantity) {
  const basePrice = 6.00
  const colorMultiplier = Math.min(colors, 2)
  let quantityDiscount = 1.0

  if (quantity >= 500) {
    quantityDiscount = 0.8
  } else if (quantity >= 250) {
    quantityDiscount = 0.85
  } else if (quantity >= 100) {
    quantityDiscount = 0.9
  }

  return basePrice * colorMultiplier * quantityDiscount
}

// Backward compatibility - main export function
export async function calculateBrandingCosts(quantity, brandingSelections, productMetafields = null) {
  return await calculateBrandingCostsWithAmrod(quantity, brandingSelections, productMetafields)
}

// Validation helper functions
export function validateBrandingSelection(selection) {
  const required = ['position', 'method', 'colors']
  
  for (const field of required) {
    if (!selection[field]) {
      return {
        isValid: false,
        error: `Missing required field: ${field}`
      }
    }
  }

  // Get color limits for method
  const maxColors = amrodBrandingService.getColorLimitsForMethod(selection.method)
  if (selection.colors > maxColors) {
    return {
      isValid: false,
      error: `Too many colors for ${selection.method}. Maximum is ${maxColors}.`
    }
  }

  return { isValid: true }
}

export function formatCurrency(amount, currency = 'ZAR') {
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: currency,
    minimumFractionDigits: 2
  }).format(amount)
}

// File validation helper
export function validateArtworkFile(file) {
  const maxSize = 10 * 1024 * 1024 // 10MB
  const allowedTypes = [
    'image/jpeg',
    'image/jpg', 
    'image/png',
    'image/gif',
    'image/svg+xml',
    'application/pdf'
  ]

  if (file.size > maxSize) {
    return {
      isValid: false,
      error: 'File size too large. Maximum size is 10MB.'
    }
  }

  if (!allowedTypes.includes(file.type)) {
    return {
      isValid: false,
      error: 'Invalid file type. Only JPG, PNG, GIF, SVG, and PDF files are allowed.'
    }
  }

  return { isValid: true }
}