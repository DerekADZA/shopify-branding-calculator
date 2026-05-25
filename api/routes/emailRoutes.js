/**
 * Email Routes for Branding Calculator
 * Handles quote email sending requests
 */

import express from 'express';
import BrandingEmailService from '../services/emailService.js';

const router = express.Router();

/**
 * POST /shop/BrandingCalculatorEmail
 * Send branding quote email to customer and sales team
 */
router.post('/BrandingCalculatorEmail', async (req, res) => {
  try {
    console.log('📧 Received email quote request:', {
      customer: req.body.customer?.name,
      email: req.body.customer?.email,
      quoteNumber: req.body.quoteNumber,
      total: req.body.quote?.total
    });

    // Validate required data
    const validationResult = validateQuoteData(req.body);
    if (!validationResult.isValid) {
      return res.status(400).json({
        success: false,
        error: 'Invalid quote data',
        details: validationResult.errors
      });
    }

    // Send email
    const emailResult = await BrandingEmailService.sendQuoteEmail(req.body);

    console.log('✅ Email sent successfully:', {
      quoteNumber: emailResult.quoteNumber,
      customerMessageId: emailResult.customerMessageId,
      salesMessageId: emailResult.salesMessageId
    });

    res.json({
      success: true,
      message: 'Quote emailed successfully',
      quoteNumber: emailResult.quoteNumber,
      messageId: emailResult.customerMessageId
    });

  } catch (error) {
    console.error('❌ Email sending failed:', error);
    
    res.status(500).json({
      success: false,
      error: 'Failed to send email',
      message: error.message
    });
  }
});

/**
 * GET /shop/email/test
 * Test email configuration (development only)
 */
router.get('/email/test', async (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(403).json({ error: 'Test endpoint not available in production' });
  }

  try {
    // Create test quote data
    const testQuoteData = generateTestQuoteData();
    
    // Send test email
    const result = await BrandingEmailService.sendQuoteEmail(testQuoteData);
    
    res.json({
      success: true,
      message: 'Test email sent successfully',
      result
    });
  } catch (error) {
    console.error('Test email failed:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * Validate quote data structure
 */
function validateQuoteData(data) {
  const errors = [];

  // Required customer information
  if (!data.customer) {
    errors.push('Customer information is required');
  } else {
    if (!data.customer.name) errors.push('Customer name is required');
    if (!data.customer.email) errors.push('Customer email is required');
    if (data.customer.email && !isValidEmail(data.customer.email)) {
      errors.push('Valid customer email is required');
    }
  }

  // Required quote information
  if (!data.quote) {
    errors.push('Quote information is required');
  } else {
    if (typeof data.quote.total !== 'number') errors.push('Quote total is required');
    if (typeof data.quote.vatAmount !== 'number') errors.push('VAT amount is required');
  }

  // Required branding information
  if (!data.branding || !data.branding.summary) {
    errors.push('Branding summary is required');
  }

  // Quote number
  if (!data.quoteNumber) {
    errors.push('Quote number is required');
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Simple email validation
 */
function isValidEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

/**
 * Generate test quote data for testing
 */
function generateTestQuoteData() {
  return {
    customer: {
      name: 'Test Customer',
      email: 'test@example.com',
      phone: '+27 12 345 6789',
      company: 'Test Company',
      notes: 'This is a test quote'
    },
    quote: {
      productTotal: 1250.00,
      brandingTotal: 600.00,
      setupCost: 442.26,
      subtotal: 2292.26,
      vatAmount: 343.84,
      total: 2636.10,
      brandingLines: [
        {
          description: 'Embroidery (EM-CLOTHING)',
          details: '2 colours',
          quantity: 1,
          unitPrice: 600.00,
          total: 600.00
        }
      ],
      isExistingSystem: false,
      isAmrodPricing: true
    },
    branding: {
      positions: ['Left Chest'],
      methods: ['EM-CLOTHING'],
      colors: [{ code: 'EM-CLOTHING', colours: 2 }],
      summary: 'Embroidery (2 colours) on Left Chest'
    },
    products: [
      {
        variantId: '42169729089584',
        quantity: 50,
        price: 25.00,
        title: 'Ladies Astana Jacket'
      }
    ],
    files: [
      { name: 'logo.png', size: 2048 }
    ],
    timestamp: new Date().toISOString(),
    quoteNumber: `QU-${String(Math.floor(Math.random() * 9000) + 1000)}`
  };
}

export default router;
