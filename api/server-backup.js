// server.js
import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import multer from 'multer'
import path from 'path'
import { fileURLToPath } from 'url'
import axios from 'axios'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
const PORT = process.env.PORT || 3000

// Middleware
app.use(cors({
  origin: ['https://admin.shopify.com', process.env.SHOPIFY_STORE_URL, 'http://localhost:3000'],
  credentials: true
}))
app.use(express.json({ limit: '10mb' }))
app.use(express.static('public'))

// Shopify GraphQL client
const shopifyClient = axios.create({
  baseURL: `${process.env.SHOPIFY_STORE_URL}/admin/api/2024-04`,
  headers: {
    'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN,
    'Content-Type': 'application/json',
  },
  timeout: 30000
})

// Configure multer for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/svg+xml', 'application/pdf']
    cb(null, allowedTypes.includes(file.mimetype))
  }
})

// --- CORE FUNCTIONS ---

function extractBrandingFromMetafields(metafields) {
  const branding = {
    positions: [],
    methods: [],
    hasLogo24: false,
    printSizes: [],
    inclusiveBranding: [],
    requiredPositions: [],
    noCoBrandingPositions: []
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

function calculateBrandingCosts(quantity, brandingSelections) {
  let totalSetupFees = 0
  let totalBrandingCost = 0
  const breakdown = []

  for (const selection of brandingSelections) {
    let setupFee = 0
    let costPerItem = 0

    // Determine costs based on method
    switch (selection.method) {
      case 'embroidery':
        setupFee = 85.00
        costPerItem = 15.00 * (selection.colors || 1)
        break
      case 'screen_print':
        setupFee = 75.00
        costPerItem = 8.00 * (selection.colors || 1)
        break
      case 'digital_print':
        setupFee = 50.00
        costPerItem = 12.00
        break
      case 'vinyl':
        setupFee = 30.00
        costPerItem = 6.00
        break
      default:
        setupFee = 50.00
        costPerItem = 10.00
    }

    const itemCost = costPerItem * quantity

    totalSetupFees += setupFee
    totalBrandingCost += itemCost

    breakdown.push({
      position: selection.position,
      method: selection.method,
      colors: selection.colors || 1,
      setupFee: setupFee,
      costPerItem: costPerItem,
      totalCost: setupFee + itemCost
    })
  }

  return {
    setupFees: totalSetupFees,
    brandingCost: totalBrandingCost,
    breakdown: breakdown
  }
}

// --- API ENDPOINTS ---

// Serve the calculator page
app.get('/calculator', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'calculator.html'))
})

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// Get branding configuration for a product
app.get('/api/branding/configure/:productId', async (req, res) => {
  try {
    const { productId } = req.params
    const { shop } = req.query

    console.log(`🔍 Getting branding config for product ${productId}`)

    // Get product with metafields
    const query = `
      query GetProduct($id: ID!) {
        product(id: $id) {
          id
          title
          handle
          vendor
          variants(first: 50) {
            edges {
              node {
                id
                title
                price
                sku
                inventoryQuantity
                selectedOptions {
                  name
                  value
                }
              }
            }
          }
          metafields(first: 50, namespace: "amrod") {
            edges {
              node {
                id
                namespace
                key
                value
              }
            }
          }
        }
      }
    `

    const response = await shopifyClient.post('/graphql.json', {
      query,
      variables: { id: `gid://shopify/Product/${productId}` }
    })

    const product = response.data.data.product

    if (!product) {
      return res.status(404).json({ error: 'Product not found' })
    }

    const metafields = product.metafields.edges.map(edge => edge.node)
    const brandingConfig = extractBrandingFromMetafields(metafields)

    console.log(`✅ Found ${brandingConfig.positions.length} branding positions`)

    res.json({
      success: true,
      product: {
        id: product.id,
        title: product.title,
        handle: product.handle,
        vendor: product.vendor,
        variants: product.variants.edges.map(edge => edge.node)
      },
      branding: brandingConfig
    })

  } catch (error) {
    console.error('Error getting branding config:', error)
    res.status(500).json({ error: 'Failed to get branding configuration' })
  }
})

// Get available branding positions
app.post('/api/branding/positions', async (req, res) => {
  try {
    const { productId, quantity } = req.body

    console.log(`🎯 Getting positions for product ${productId}, quantity ${quantity}`)

    // Get product branding data
    const query = `
      query GetProductMetafields($id: ID!) {
        product(id: $id) {
          metafields(first: 50, namespace: "amrod") {
            edges {
              node {
                key
                value
              }
            }
          }
        }
      }
    `

    const response = await shopifyClient.post('/graphql.json', {
      query,
      variables: { id: `gid://shopify/Product/${productId}` }
    })

    const metafields = response.data.data.product.metafields.edges.map(edge => edge.node)
    const brandingConfig = extractBrandingFromMetafields(metafields)

    // Filter positions based on quantity requirements if any
    const availablePositions = brandingConfig.positions.map(position => ({
      name: position,
      description: `Professional branding on ${position.toLowerCase()}`,
      maxSize: "Standard size",
      available: true
    }))

    res.json({
      success: true,
      positions: availablePositions
    })

  } catch (error) {
    console.error('Error getting positions:', error)
    res.status(500).json({ error: 'Failed to get branding positions' })
  }
})

// Get available branding methods
app.post('/api/branding/methods', async (req, res) => {
  try {
    const { productId, selectedPositions } = req.body

    console.log(`🎨 Getting methods for positions:`, selectedPositions)

    // For each position, return available methods
    const methodsData = selectedPositions.map(position => ({
      position: position,
      availableMethods: [
        { id: 'embroidery', name: 'Embroidery', setup: 85.00, description: 'High-quality embroidered logo' },
        { id: 'screen_print', name: 'Screen Print', setup: 75.00, description: 'Vibrant screen printed design' },
        { id: 'digital_print', name: 'Digital Print', setup: 50.00, description: 'Full-color digital printing' },
        { id: 'vinyl', name: 'Vinyl', setup: 30.00, description: 'Durable vinyl application' }
      ]
    }))

    res.json({
      success: true,
      methods: methodsData
    })

  } catch (error) {
    console.error('Error getting methods:', error)
    res.status(500).json({ error: 'Failed to get branding methods' })
  }
})

// Get color options
app.post('/api/branding/colors', async (req, res) => {
  try {
    const { selectedMethods } = req.body

    console.log(`🌈 Getting colors for methods:`, selectedMethods.map(m => m.id))

    const colorOptions = selectedMethods.map(method => {
      let maxColors = 6
      
      switch (method.id) {
        case 'embroidery':
          maxColors = 6
          break
        case 'screen_print':
          maxColors = 4
          break
        case 'digital_print':
          maxColors = 1 // Full color
          break
        case 'vinyl':
          maxColors = 2
          break
      }

      return {
        method: method.id,
        position: method.position,
        maxColors: maxColors,
        colorOptions: Array.from({ length: maxColors }, (_, i) => i + 1)
      }
    })

    res.json({
      success: true,
      colors: colorOptions
    })

  } catch (error) {
    console.error('Error getting colors:', error)
    res.status(500).json({ error: 'Failed to get color options' })
  }
})

// Handle artwork upload
app.post('/api/branding/artwork', upload.single('artwork'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' })
    }

    const { position, productId } = req.body
    
    console.log(`📁 Processing artwork for position ${position}`)

    // In a real implementation, you'd upload to Shopify Files API or cloud storage
    // For now, we'll just return metadata
    const artworkData = {
      id: `artwork_${Date.now()}_${position}`,
      filename: req.file.originalname,
      size: req.file.size,
      mimetype: req.file.mimetype,
      position: position,
      productId: productId,
      uploadedAt: new Date().toISOString(),
      // In production, you'd have a real URL here
      url: `/uploads/${Date.now()}_${req.file.originalname}`
    }

    res.json({
      success: true,
      artwork: artworkData
    })

  } catch (error) {
    console.error('Error uploading artwork:', error)
    res.status(500).json({ error: 'Failed to upload artwork' })
  }
})

// Calculate quote
app.post('/api/branding/quote', async (req, res) => {
  try {
    const { productId, variantId, quantity, brandingSelections } = req.body

    console.log(`💰 Calculating quote for ${quantity} items with ${brandingSelections.length} branding positions`)

    // Get variant price
    const query = `
      query GetVariant($id: ID!) {
        productVariant(id: $id) {
          id
          title
          price
          product {
            title
          }
        }
      }
    `

    const response = await shopifyClient.post('/graphql.json', {
      query,
      variables: { id: `gid://shopify/ProductVariant/${variantId}` }
    })

    const variant = response.data.data.productVariant
    const basePrice = parseFloat(variant.price)

    // Calculate branding costs
    const brandingCosts = calculateBrandingCosts(quantity, brandingSelections)

    const subtotal = basePrice * quantity
    const totalBrandingCost = brandingCosts.setupFees + brandingCosts.brandingCost
    const beforeVat = subtotal + totalBrandingCost
    const vat = beforeVat * 0.15
    const total = beforeVat + vat

    const quote = {
      basePrice: basePrice,
      quantity: quantity,
      subtotal: subtotal,
      branding: {
        cost: brandingCosts.brandingCost,
        setupFees: brandingCosts.setupFees,
        totalCost: totalBrandingCost,
        breakdown: brandingCosts.breakdown
      },
      beforeVat: beforeVat,
      vat: vat,
      total: total,
      currency: 'ZAR',
      quoteId: `quote_${Date.now()}`,
      validUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString() // 7 days
    }

    console.log(`✅ Quote calculated: R${total.toFixed(2)} total`)

    res.json({
      success: true,
      quote: quote
    })

  } catch (error) {
    console.error('Error calculating quote:', error)
    res.status(500).json({ error: 'Failed to calculate quote' })
  }
})

// Error handling middleware
app.use((error, req, res, next) => {
  console.error('Unhandled error:', error)
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File too large. Maximum size is 10MB.' })
    }
  }
  res.status(500).json({ error: 'Internal server error' })
})

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Branding Calculator API running on port ${PORT}`)
  console.log(`📊 Health check: http://localhost:${PORT}/health`)
  console.log(`🎨 Calculator: http://localhost:${PORT}/calculator`)
})