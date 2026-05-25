// server.js - ES Module version
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

// ES module equivalent of __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// CORS Configuration — add your store domains via ALLOWED_ORIGINS env var
// e.g. ALLOWED_ORIGINS=https://your-store.co.za,https://your-store.myshopify.com
const envOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim())
  : [];

const allowedOrigins = [
  ...envOrigins,
  /\.myshopify\.com$/,
  /\.myshopifypreview\.com$/,
  /\.ngrok\.io$/,
  /\.ngrok\-free\.app$/,
  'http://localhost:3000',
  'http://localhost:5173'   
];

app.use(cors({
  origin: allowedOrigins,
  credentials: false,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Origin', 'Accept']
}));

// Middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.static('public'));

// Create directories if they don't exist
const dirs = ['public/cache', 'public/uploads'];
dirs.forEach(dir => {
  const fullPath = path.join(__dirname, dir);
  if (!fs.existsSync(fullPath)) {
    fs.mkdirSync(fullPath, { recursive: true });
    console.log(`✅ Created directory: ${dir}`);
  }
});

// Import routes with individual error handling
let brandingRoutes, healthRoutes, emailRoutes;

// Load branding routes (with fallback)
try {
  const brandingModule = await import('./routes/branding.js');
  brandingRoutes = brandingModule.default;
  console.log('✅ Branding routes loaded');
} catch (error) {
  console.warn('⚠️ Branding routes failed to load:', error.message);
  brandingRoutes = express.Router();
  brandingRoutes.get('/prices', (req, res) => {
    res.json({ ok: true, message: 'Branding routes not yet implemented', data: [] });
  });
}

// Load health routes (with fallback)
try {
  const healthModule = await import('./routes/health.js');
  healthRoutes = healthModule.default;
  console.log('✅ Health routes loaded');
} catch (error) {
  console.warn('⚠️ Health routes failed to load:', error.message);
  healthRoutes = express.Router();
  healthRoutes.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });
}

// Load email routes (with fallback)
try {
  const emailModule = await import('./routes/emailRoutes.js');
  emailRoutes = emailModule.default;
  console.log('✅ Email routes loaded');
} catch (error) {
  console.warn('⚠️ Email routes failed to load:', error.message);
  emailRoutes = express.Router();
  emailRoutes.post('/BrandingCalculatorEmail', (req, res) => {
    res.json({ success: false, message: 'Email service not yet configured' });
  });
  emailRoutes.get('/email/test', (req, res) => {
    res.json({ success: false, message: 'Email service not yet configured' });
  });
}

// Routes
app.use('/api/branding', brandingRoutes);
app.use('/shop', emailRoutes);
app.use('/', healthRoutes);

// Root route
app.get('/', (req, res) => {
  res.json({
    message: 'Shopify Branding Calculator API',
    version: '1.0.0',
    endpoints: {
      health: '/health',
      branding_prices: '/api/branding/prices',
      branding_quote: '/api/branding/quote',
      email_quote: '/shop/BrandingCalculatorEmail',
      email_test: '/shop/email/test'
    },
    timestamp: new Date().toISOString()
  });
});

// Test route for development
app.get('/test', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Branding Calculator Test</title>
      <meta charset="utf-8">
      <style>
        body { font-family: Arial, sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; }
        .endpoint { background: #f5f5f5; padding: 15px; margin: 10px 0; border-radius: 5px; }
        .method { color: #007bff; font-weight: bold; }
        button { background: #007bff; color: white; padding: 10px 15px; border: none; border-radius: 4px; cursor: pointer; }
        button:hover { background: #0056b3; }
        pre { background: #f8f9fa; padding: 10px; border-radius: 4px; overflow-x: auto; }
      </style>
    </head>
    <body>
      <h1>🧮 Branding Calculator API Test</h1>
      <p>Server running on: <strong>http://localhost:${PORT}</strong></p>
      
      <div class="endpoint">
        <h3><span class="method">GET</span> /health</h3>
        <button onclick="testEndpoint('/health')">Test Health</button>
      </div>
      
      <div class="endpoint">
        <h3><span class="method">GET</span> /api/branding/prices</h3>
        <button onclick="testEndpoint('/api/branding/prices')">Test Prices</button>
      </div>
      
      <div id="results"></div>
      
      <script>
        async function testEndpoint(path) {
          const results = document.getElementById('results');
          results.innerHTML = '<p>Testing ' + path + '...</p>';
          
          try {
            const response = await fetch(path);
            const data = await response.json();
            results.innerHTML = '<h3>Response from ' + path + ':</h3><pre>' + JSON.stringify(data, null, 2) + '</pre>';
          } catch (error) {
            results.innerHTML = '<h3>Error:</h3><pre>' + error.message + '</pre>';
          }
        }
      </script>
    </body>
    </html>
  `);
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('❌ Server error:', err);
  res.status(500).json({
    ok: false,
    message: 'Internal server error',
    error: process.env.NODE_ENV === 'development' ? err.message : 'Something went wrong'
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    ok: false,
    message: 'Endpoint not found',
    path: req.path
  });
});

// Start server
app.listen(PORT, () => {
  console.log('\n🚀 Shopify Branding Calculator Server');
  console.log('═══════════════════════════════════════');
  console.log(`📍 Server: http://localhost:${PORT}`);
  console.log(`💚 Health: http://localhost:${PORT}/health`);
  console.log(`🏠 Home:   http://localhost:${PORT}/`);
  console.log(`🧪 Test:   http://localhost:${PORT}/test`);
  console.log(`🔧 API:    http://localhost:${PORT}/api/branding/prices`);
  console.log('═══════════════════════════════════════\n');
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('🛑 SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('\n🛑 SIGINT received, shutting down gracefully');
  process.exit(0);
});