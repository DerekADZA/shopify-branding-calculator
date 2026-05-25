# Shopify Branding Calculator

![Node.js](https://img.shields.io/badge/Node.js-≥18-339933?logo=nodedotjs&logoColor=white)
![Shopify](https://img.shields.io/badge/Shopify-Theme%20Extension-96BF48?logo=shopify&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)
![Status](https://img.shields.io/badge/status-live%20in%20production-brightgreen)

A full-stack branding cost calculator for Shopify promotional merchandise stores. Customers select a branding method and quantity directly on the product page and instantly see the cost — before they add to cart.

> **Live on:** [webrandstuff.co.za](https://webrandstuff.co.za)

---

## ✨ Features

- **Real-time branding quotes** — customers get instant pricing on the product page, no page reload
- **Live Amrod pricing** — the API fetches current branding prices from the Amrod vendor portal and caches them
- **All branding methods** — embroidery, screen print, heat transfer, laser engraving, and more
- **Quantity-based pricing** — price per unit drops with volume; the calculator reflects this dynamically
- **Mobile responsive** — dedicated mobile layout with touch-friendly UI
- **In-page modal** — branding calculator opens as a modal without leaving the product page
- **Quote generation** — customers can request a formal quote by email
- **Add to cart flow** — branding options are attached as line item properties on checkout

---

## 🏗️ Architecture

This project has two independent parts that work together:

```
branding-calculator/
├── api/                        # Node.js / Express backend
│   ├── server.js               # Express app entry point
│   ├── controllers/
│   │   └── brandingController.js   # Request handlers
│   ├── services/
│   │   ├── amrodBrandingService.js  # Fetches live prices from Amrod
│   │   └── branding/
│   │       ├── fetchPrices.js       # HTTP layer for Amrod branding API
│   │       ├── priceCache.js        # In-memory + file cache
│   │       └── quoteCalc.js         # Pricing calculation logic
│   ├── routes/
│   │   ├── branding.js         # /api/branding/* routes
│   │   └── health.js           # /health check
│   ├── utils/
│   │   ├── brandingUtils.js    # Shared helpers
│   │   └── fileStore.js        # JSON file persistence
│   └── src/                    # TypeScript source (calculator core)
│       ├── core/               # API types, formatters, utilities
│       └── features/           # Calculator logic, quantity tiers
│
├── theme/                      # Shopify theme files (drop into any Dawn theme)
│   ├── assets/
│   │   ├── branding-calculator.js          # Main calculator JS
│   │   ├── branding-calculator-mobile.js   # Mobile-specific behaviour
│   │   └── branding-calculator.css.liquid  # Styles (uses theme vars)
│   └── snippets/
│       ├── branding-calculator-modal.liquid    # Calculator modal HTML
│       ├── branding-calculator-button.liquid   # Trigger button
│       └── product-buttons-with-branding.liquid # Product page integration
│
└── tests/
    └── branding-calculator.spec.js   # Vitest test suite
```

**Request flow:**

```
Customer clicks "Add Branding" on product page
        │
        ▼
theme/snippets/branding-calculator-modal.liquid   (renders modal)
        │
        ▼
theme/assets/branding-calculator.js              (handles UI)
        │  POST /api/branding/quote
        ▼
api/controllers/brandingController.js
        │
        ▼
api/services/amrodBrandingService.js ──► Amrod Branding API
        │                                (cached in priceCache.js)
        ▼
Quote returned → displayed to customer
```

---

## 🚀 Setup

### 1. Backend API

```bash
cd api
npm install
cp .env.example .env
# Add your Amrod credentials and Shopify token
node server.js
```

The API runs on `http://localhost:3000` by default.

**Required environment variables:**

```env
# Amrod
AMROD_EMAIL=your@email.com
AMROD_PASSWORD=yourpassword
AMROD_CUSTOMER_CODE=YOURCUSTCODE

# Shopify (for cart integration)
SHOPIFY_STORE_URL=https://your-store.myshopify.com
SHOPIFY_ADMIN_API_TOKEN=shpat_xxxx
```

### 2. Shopify Theme Integration

Copy the theme files into your Shopify theme:

| Source | Destination in theme |
|---|---|
| `theme/assets/branding-calculator.js` | `assets/` |
| `theme/assets/branding-calculator-mobile.js` | `assets/` |
| `theme/assets/branding-calculator.css.liquid` | `assets/` |
| `theme/snippets/branding-calculator-modal.liquid` | `snippets/` |
| `theme/snippets/branding-calculator-button.liquid` | `snippets/` |
| `theme/snippets/product-buttons-with-branding.liquid` | `snippets/` |

Then in your product template, replace the default add-to-cart buttons with:

```liquid
{% render 'product-buttons-with-branding', product: product %}
```

And include the modal at the bottom of the product template:

```liquid
{% render 'branding-calculator-modal' %}
{{ 'branding-calculator.js' | asset_url | script_tag }}
{{ 'branding-calculator.css.liquid' | asset_url | stylesheet_tag }}
```

---

## 🧪 Tests

```bash
cd api
npm test
```

Tests use [Vitest](https://vitest.dev/) and cover the calculator logic, price caching, and API response formatting.

---

## 🚢 Deployment

The API can be deployed to any Node.js host. For [Render.com](https://render.com):

1. Create a new **Web Service**
2. Connect your GitHub repo
3. Build command: `cd api && npm install`
4. Start command: `cd api && node server.js`
5. Add environment variables from `.env.example`

Update the `API_BASE_URL` in `branding-calculator.js` to point to your deployed API URL.

---

## License

MIT © [Derek Whitton](https://github.com/DerekADZA)
