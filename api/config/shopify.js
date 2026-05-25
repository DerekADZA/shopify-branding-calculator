// config/shopify.js
import axios from 'axios'

export const shopifyClient = axios.create({
  baseURL: `${process.env.SHOPIFY_STORE_URL}/admin/api/2025-07`,
  headers: {
    'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN,
    'Content-Type': 'application/json',
  },
  timeout: 30000
})