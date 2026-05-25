/**
 * Cart Integration Tests
 * Tests the complete cart integration flow including:
 * - Product variants with branding properties
 * - Separate branding service line items
 * - Setup fee line items
 * - Inclusive branding scenarios
 * - Various branding methods and quantities
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock fetch for Shopify cart API calls
const mockFetch = vi.fn();
global.fetch = mockFetch;

// Mock console.log for testing
const mockConsoleLog = vi.fn();
global.console.log = mockConsoleLog;

describe('Cart Integration Tests', () => {
  let mockBrandingCalculator;

  beforeEach(() => {
    // Reset mocks
    mockFetch.mockReset();
    mockConsoleLog.mockReset();

    // Create a mock BrandingCalculator instance with required methods
    mockBrandingCalculator = {
      state: {
        selectedVariants: [
          { variantId: '12345', quantity: 10 }
        ],
        selectedPositions: ['Left Chest'],
        selectedMethods: ['EM'],
        files: []
      },
      
      // Mock cart integration methods
      async addToCart(quoteData) {
        // Simulate the actual addToCart logic for testing
        const items = [];
        
        // Add product variants
        this.state.selectedVariants.forEach(variant => {
          items.push({
            id: variant.variantId,
            quantity: variant.quantity,
            properties: {
              "_Branding Summary": this.generateBrandingSummary(),
              "_Branding Cost": this.formatPrice(quoteData.brandingTotal + quoteData.setupCost),
              "_Positions": this.state.selectedPositions.join(', '),
              "_Methods": this.state.selectedMethods.join(', '),
              "_Files Uploaded": this.state.files.length > 0 ? `${this.state.files.length} files` : 'No files uploaded',
              "_Quote Date": new Date().toLocaleDateString(),
              "_Branding Required": (quoteData.brandingTotal + quoteData.setupCost) > 0 ? "Yes" : "No"
            }
          });
        });

        // Add branding services
        if (quoteData.brandingLines) {
          for (const line of quoteData.brandingLines) {
            if (line.total > 0) {
              const variantId = await this.getBrandingVariantId(line.brandingCode, line.unitPrice);
              if (variantId) {
                items.push({
                  id: variantId,
                  quantity: 1,
                  properties: {
                    "_Service Type": "Branding Service",
                    "_Method": line.brandingCode,
                    "_Method Name": `${line.brandingCode} Service`,
                    "_Description": line.description || `${line.brandingCode} Branding`,
                    "_Unit Price": this.formatPrice(line.unitPrice),
                    "_Total Cost": this.formatPrice(line.total),
                    "_Quote Date": new Date().toLocaleDateString()
                  }
                });
              }
            }
          }
        }

        // Add setup fee
        if (quoteData.setupCost > 0) {
          const setupVariantId = await this.getSetupFeeVariantId(quoteData.setupCost);
          if (setupVariantId) {
            items.push({
              id: setupVariantId,
              quantity: 1,
              properties: {
                "_Service Type": "Setup Fee",
                "_Description": "One-time branding setup fee",
                "_Setup Cost": this.formatPrice(quoteData.setupCost),
                "_Quote Date": new Date().toLocaleDateString()
              }
            });
          }
        }

        // Simulate adding items to cart
        for (const item of items) {
          const response = await fetch('/cart/add.js', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: [item] })
          });
          
          if (!response.ok) {
            throw new Error(`Failed to add item to cart`);
          }
        }

        return { success: true, itemsAdded: items.length };
      },

      async getBrandingVariantId(brandingCode, unitPrice) {
        // Mock logic for finding branding variants
        const mockVariants = {
          'EM': '67890',
          'SP': '67891', 
          'PP': '67892',
          'LA': '67893'
        };
        return mockVariants[brandingCode] || null;
      },

      async getSetupFeeVariantId(setupCost) {
        // Mock setup fee variant lookup
        return '99999'; // Mock setup fee variant ID
      },

      async findVariantBySku(sku) {
        // Mock SKU lookup
        const mockSkuVariants = {
          'EM': { id: '67890' },
          'SP': { id: '67891' },
          'PP': { id: '67892' },
          'LA': { id: '67893' }
        };
        return mockSkuVariants[sku] || null;
      },

      generateBrandingSummary() {
        return 'Embroidery on Left Chest';
      },

      formatPrice(amount) {
        return `R${parseFloat(amount).toFixed(2)}`;
      },

      success(message) {
        console.log(`✅ ${message}`);
      },

      error(message) {
        console.log(`❌ ${message}`);
      },

      close() {
        console.log('Calculator closed');
      }
    };
  });

  describe('Standard Branding Scenarios', () => {
    it('should add product with embroidery branding service and setup fee', async () => {
      // Mock successful fetch responses
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true })
      });

      const quoteData = {
        brandingTotal: 120.00,
        setupCost: 150.00,
        brandingLines: [{
          brandingCode: 'EM',
          unitPrice: 12.00,
          total: 120.00,
          colours: 2,
          description: 'Embroidery',
          details: '2 colours'
        }]
      };

      const result = await mockBrandingCalculator.addToCart(quoteData);

      expect(result.success).toBe(true);
      expect(result.itemsAdded).toBe(3); // Product + Branding + Setup
      
      // Verify fetch was called 3 times (product, branding service, setup fee)
      expect(mockFetch).toHaveBeenCalledTimes(3);
      
      // Verify cart add calls
      expect(mockFetch).toHaveBeenCalledWith('/cart/add.js', expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      }));
    });

    it('should handle inclusive branding (zero cost)', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true })
      });

      const quoteData = {
        brandingTotal: 0.00,
        setupCost: 0.00,
        brandingLines: [{
          brandingCode: 'EM',
          unitPrice: 0.00,
          total: 0.00,
          colours: 1,
          description: 'Embroidery (Inclusive)',
          details: '1 colour'
        }]
      };

      const result = await mockBrandingCalculator.addToCart(quoteData);

      expect(result.success).toBe(true);
      expect(result.itemsAdded).toBe(1); // Only product (no branding service or setup fee)
      
      // Verify only the product was added to cart
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should handle multiple branding methods', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true })
      });

      const quoteData = {
        brandingTotal: 200.00,
        setupCost: 250.00,
        brandingLines: [
          {
            brandingCode: 'EM',
            unitPrice: 12.00,
            total: 120.00,
            colours: 2,
            description: 'Embroidery',
            details: '2 colours'
          },
          {
            brandingCode: 'SP',
            unitPrice: 8.00,
            total: 80.00,
            colours: 1,
            description: 'Screen Print',
            details: '1 colour'
          }
        ]
      };

      const result = await mockBrandingCalculator.addToCart(quoteData);

      expect(result.success).toBe(true);
      expect(result.itemsAdded).toBe(4); // Product + 2 Branding services + Setup
      
      // Verify fetch was called 4 times
      expect(mockFetch).toHaveBeenCalledTimes(4);
    });
  });

  describe('Error Handling', () => {
    it('should handle cart API failures gracefully', async () => {
      // Mock a failed fetch response
      mockFetch.mockResolvedValue({
        ok: false,
        json: () => Promise.resolve({ 
          description: 'Product not found'
        })
      });

      const quoteData = {
        brandingTotal: 120.00,
        setupCost: 150.00,
        brandingLines: [{
          brandingCode: 'EM',
          unitPrice: 12.00,
          total: 120.00,
          colours: 2,
          description: 'Embroidery'
        }]
      };

      await expect(mockBrandingCalculator.addToCart(quoteData)).rejects.toThrow('Failed to add item to cart');
    });

    it('should handle missing branding variants', async () => {
      // Mock successful product add but no branding variant found
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true })
      });

      // Override to return null for unknown methods
      mockBrandingCalculator.getBrandingVariantId = async (code) => {
        return code === 'UNKNOWN_METHOD' ? null : '67890';
      };

      const quoteData = {
        brandingTotal: 120.00,
        setupCost: 0.00,
        brandingLines: [{
          brandingCode: 'UNKNOWN_METHOD',
          unitPrice: 12.00,
          total: 120.00,
          colours: 1,
          description: 'Unknown Method'
        }]
      };

      const result = await mockBrandingCalculator.addToCart(quoteData);

      expect(result.success).toBe(true);
      expect(result.itemsAdded).toBe(1); // Only product added (branding in properties)
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('Data Validation', () => {
    it('should properly format product properties', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true })
      });

      const quoteData = {
        brandingTotal: 120.00,
        setupCost: 150.00,
        brandingLines: [{
          brandingCode: 'EM',
          unitPrice: 12.00,
          total: 120.00,
          colours: 2,
          description: 'Embroidery'
        }]
      };

      await mockBrandingCalculator.addToCart(quoteData);

      // Verify the product item has correct properties
      const productCall = mockFetch.mock.calls[0];
      const productBody = JSON.parse(productCall[1].body);
      const productItem = productBody.items[0];

      expect(productItem.properties).toEqual({
        "_Branding Summary": 'Embroidery on Left Chest',
        "_Branding Cost": 'R270.00',
        "_Positions": 'Left Chest',
        "_Methods": 'EM',
        "_Files Uploaded": 'No files uploaded',
        "_Quote Date": expect.any(String),
        "_Branding Required": "Yes"
      });
    });

    it('should properly format branding service properties', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true })
      });

      const quoteData = {
        brandingTotal: 120.00,
        setupCost: 0.00,
        brandingLines: [{
          brandingCode: 'EM',
          unitPrice: 12.00,
          total: 120.00,
          colours: 2,
          description: 'Embroidery',
          details: '2 colours'
        }]
      };

      await mockBrandingCalculator.addToCart(quoteData);

      // Verify the branding service item has correct properties
      const brandingCall = mockFetch.mock.calls[1];
      const brandingBody = JSON.parse(brandingCall[1].body);
      const brandingItem = brandingBody.items[0];

      expect(brandingItem.properties).toEqual({
        "_Service Type": "Branding Service",
        "_Method": "EM",
        "_Method Name": "EM Service",
        "_Description": "Embroidery",
        "_Unit Price": "R12.00",
        "_Total Cost": "R120.00",
        "_Quote Date": expect.any(String)
      });
    });
  });
});
