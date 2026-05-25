// controllers/brandingController.js - Updated for multi-variant support

import amrodBrandingService from '../services/amrodBrandingService.js';
import quoteCalc from '../services/branding/quoteCalc.js';

const brandingController = {
  // Existing price methods...
  
  async generateQuote(req, res) {
    try {
      const { 
        productId, 
        selectedVariants, // Array of {variantId, title, price, quantity, available}
        totalQuantity,
        positions, 
        methods 
      } = req.body;

      // Validation
      if (!selectedVariants || !Array.isArray(selectedVariants) || selectedVariants.length === 0) {
        return res.status(400).json({ 
          ok: false, 
          message: 'Selected variants are required' 
        });
      }

      if (!methods || !Array.isArray(methods) || methods.length === 0) {
        return res.status(400).json({ 
          ok: false, 
          message: 'Branding methods are required' 
        });
      }

      // Get current branding prices
      const priceCache = await amrodBrandingService.getCachedPrices();
      if (!priceCache || !priceCache.data) {
        return res.status(500).json({ 
          ok: false, 
          message: 'Branding prices not available' 
        });
      }

      // Calculate quote
      const quote = await quoteCalc.calculateMultiVariantQuote({
        selectedVariants,
        totalQuantity,
        positions: positions || [],
        methods,
        priceCache: priceCache.data
      });

      res.json({
        ok: true,
        lines: quote.lines,
        total: quote.total,
        productTotal: quote.productTotal,
        brandingTotal: quote.brandingTotal,
        breakdown: quote.breakdown
      });

    } catch (error) {
      console.error('Quote generation error:', error);
      res.status(500).json({ 
        ok: false, 
        message: 'Failed to generate quote' 
      });
    }
  },

  async emailQuote(req, res) {
    try {
      const { 
        email, 
        quote, 
        selectedVariants, 
        positions, 
        methods 
      } = req.body;

      // Validation
      if (!email || !email.includes('@')) {
        return res.status(400).json({ 
          ok: false, 
          message: 'Valid email address is required' 
        });
      }

      if (!quote || !selectedVariants) {
        return res.status(400).json({ 
          ok: false, 
          message: 'Quote data is required' 
        });
      }

      // TODO: Implement email service (Nodemailer, SendGrid, etc.)
      // For now, just log the data
      console.log('Email quote request:', {
        email,
        selectedVariants: selectedVariants.length,
        total: quote.total,
        positions: positions?.length || 0,
        methods: methods?.length || 0
      });

      // Simulate email sending
      setTimeout(() => {
        res.json({
          ok: true,
          message: 'Quote emailed successfully'
        });
      }, 1000);

    } catch (error) {
      console.error('Email quote error:', error);
      res.status(500).json({ 
        ok: false, 
        message: 'Failed to email quote' 
      });
    }
  }
};

export default brandingController;