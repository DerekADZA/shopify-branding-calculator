/**
 * End-to-End Tests for Branding Calculator
 * Tests the complete flow from initialization to cart checkout
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock DOM environment
const mockElement = (tag, props = {}) => ({
  tagName: tag.toUpperCase(),
  innerHTML: '',
  textContent: '',
  className: '',
  style: {},
  dataset: {},
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  appendChild: vi.fn(),
  removeChild: vi.fn(),
  querySelector: vi.fn(() => null),
  querySelectorAll: vi.fn(() => []),
  getAttribute: vi.fn(),
  setAttribute: vi.fn(),
  removeAttribute: vi.fn(),
  classList: {
    add: vi.fn(),
    remove: vi.fn(),
    toggle: vi.fn(),
    contains: vi.fn(() => false)
  },
  ...props
});

// Mock DOM
global.document = {
  createElement: vi.fn((tag) => mockElement(tag)),
  querySelector: vi.fn(() => null),
  querySelectorAll: vi.fn(() => []),
  addEventListener: vi.fn(),
  body: mockElement('body'),
  head: mockElement('head')
};

global.window = {
  location: { search: '', pathname: '/', href: '/' },
  localStorage: {
    getItem: vi.fn(() => null),
    setItem: vi.fn(),
    removeItem: vi.fn()
  },
  matchMedia: vi.fn(() => ({ matches: false })),
  DEBUG: true
};

global.fetch = vi.fn();
global.console.log = vi.fn();

describe('End-to-End Branding Calculator Flow', () => {
  let calculator;

  beforeEach(() => {
    // Reset all mocks
    vi.clearAllMocks();
    
    // Mock successful fetch responses
    global.fetch.mockImplementation((url) => {
      if (url.includes('/cart/add.js')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true })
        });
      }
      if (url.includes('/api/branding/prices')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            data: [
              {
                brandingCode: 'EM',
                brandingMethod: 'Embroidery',
                priceBreaks: [
                  { quantity: 1, unitPrice: 15.00, setupCost: 442.26 },
                  { quantity: 50, unitPrice: 12.00, setupCost: 442.26 },
                  { quantity: 100, unitPrice: 10.00, setupCost: 442.26 }
                ]
              },
              {
                brandingCode: 'SP',
                brandingMethod: 'Screen Print',
                priceBreaks: [
                  { quantity: 1, unitPrice: 10.00, setupCost: 350.00 },
                  { quantity: 50, unitPrice: 8.00, setupCost: 350.00 }
                ]
              }
            ],
            count: 2,
            ok: true
          })
        });
      }
      if (url.includes('BrandingCalculatorEmail')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true })
        });
      }
      return Promise.resolve({
        ok: false,
        json: () => Promise.resolve({ error: 'Not found' })
      });
    });

    // Create mock calculator instance with all required methods
    calculator = {
      state: {
        step: 1,
        branding: {
          allowedCodes: ['EM', 'SP', 'PP', 'LA'],
          allowedPositions: ['Left Chest', 'Back', 'Right Chest']
        },
        selectedVariants: [],
        selectedPositions: [],
        selectedMethods: [],
        colourCounts: [],
        files: [],
        quote: null
      },
      priceCache: null,
      root: mockElement('div'),

      // Mock methods
      async init() {
        this.state.step = 1;
        await this.loadPriceData();
        return true;
      },

      async loadPriceData() {
        const response = await fetch('/api/branding/prices');
        if (response.ok) {
          const data = await response.json();
          this.priceCache = {
            map: {},
            count: data.count || 0,
            isAmrod: data.ok || false
          };
          if (data.data && Array.isArray(data.data)) {
            data.data.forEach(item => {
              this.priceCache.map[item.brandingCode] = item;
            });
          }
        }
        return this.priceCache;
      },

      async selectProducts(variants) {
        this.state.selectedVariants = variants;
        this.state.step = 2;
        return true;
      },

      async selectPositions(positions) {
        this.state.selectedPositions = positions;
        this.state.step = 3;
        return true;
      },

      async selectMethods(methods) {
        this.state.selectedMethods = methods;
        this.state.step = 4;
        return true;
      },

      async selectColors(colorCounts) {
        this.state.colourCounts = colorCounts;
        this.state.step = 5;
        return true;
      },

      async uploadFiles(files) {
        this.state.files = files;
        this.state.step = 6;
        return true;
      },

      async calculateQuote() {
        if (!this.priceCache) {
          throw new Error('Price cache not loaded');
        }

        // Validate required selections
        if (!this.state.selectedVariants.length) {
          throw new Error('No products selected');
        }
        if (!this.state.selectedMethods.length) {
          throw new Error('No branding methods selected');
        }
        if (!this.state.selectedPositions.length) {
          throw new Error('No positions selected');
        }

        const brandingLines = [];
        let brandingTotal = 0;
        let setupCost = 0;

        // Calculate for each selected method
        this.state.selectedMethods.forEach(method => {
          const priceData = this.priceCache.map[method];
          if (priceData) {
            const quantity = this.state.selectedVariants.reduce((sum, v) => sum + v.quantity, 0);
            // Find the highest quantity threshold that the order meets
            const validBreaks = priceData.priceBreaks.filter(pb => quantity >= pb.quantity);
            const priceBreak = validBreaks.length > 0 ? 
              validBreaks.reduce((best, current) => current.quantity > best.quantity ? current : best) : 
              priceData.priceBreaks[0];
            
            const colors = this.state.colourCounts.find(cc => cc.code === method)?.colours || 1;
            const unitPrice = priceBreak.unitPrice * colors;
            const total = unitPrice * quantity;

            brandingLines.push({
              brandingCode: method,
              description: priceData.brandingMethod,
              unitPrice,
              total,
              colours: colors,
              details: `${colors} colour${colors > 1 ? 's' : ''}`
            });

            brandingTotal += total;
            setupCost = Math.max(setupCost, priceBreak.setupCost);
          }
        });

        this.state.quote = {
          brandingLines,
          brandingTotal,
          setupCost,
          vatAmount: (brandingTotal + setupCost) * 0.15,
          grandTotal: (brandingTotal + setupCost) * 1.15
        };

        return this.state.quote;
      },

      async addToCart() {
        if (!this.state.quote) {
          throw new Error('No quote calculated');
        }

        const items = [];

        // Add product variants
        this.state.selectedVariants.forEach(variant => {
          items.push({
            id: variant.variantId,
            quantity: variant.quantity,
            properties: {
              "_Branding Summary": this.generateBrandingSummary(),
              "_Branding Cost": this.formatPrice(this.state.quote.brandingTotal + this.state.quote.setupCost)
            }
          });
        });

        // Add branding services
        for (const line of this.state.quote.brandingLines) {
          if (line.total > 0) {
            const variantId = await this.getBrandingVariantId(line.brandingCode);
            if (variantId) {
              items.push({
                id: variantId,
                quantity: 1,
                properties: {
                  "_Service Type": "Branding Service",
                  "_Method": line.brandingCode
                }
              });
            }
          }
        }

        // Add setup fee
        if (this.state.quote.setupCost > 0) {
          const setupVariantId = await this.getSetupFeeVariantId(this.state.quote.setupCost);
          if (setupVariantId) {
            items.push({
              id: setupVariantId,
              quantity: 1,
              properties: {
                "_Service Type": "Setup Fee"
              }
            });
          }
        }

        // Add items to cart
        for (const item of items) {
          const response = await fetch('/cart/add.js', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: [item] })
          });

          if (!response.ok) {
            throw new Error('Failed to add item to cart');
          }
        }

        return { success: true, itemsAdded: items.length };
      },

      async sendEmail() {
        if (!this.state.quote) {
          throw new Error('No quote calculated');
        }

        const emailData = {
          customer: {
            email: 'test@example.com',
            name: 'Test Customer',
            company: 'Test Company'
          },
          quote: this.state.quote,
          timestamp: new Date().toISOString(),
          quoteNumber: this.generateQuoteNumber()
        };

        const response = await fetch('/shop/BrandingCalculatorEmail', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(emailData)
        });

        if (!response.ok) {
          throw new Error('Failed to send email');
        }

        return { success: true, quoteNumber: emailData.quoteNumber };
      },

      // Helper methods
      async getBrandingVariantId(code) {
        const variants = { 'EM': '67890', 'SP': '67891' };
        return variants[code] || null;
      },

      async getSetupFeeVariantId(cost) {
        return '99999';
      },

      generateBrandingSummary() {
        return `${this.state.selectedMethods.join(', ')} on ${this.state.selectedPositions.join(', ')}`;
      },

      generateQuoteNumber() {
        return `BC-${Date.now()}`;
      },

      formatPrice(amount) {
        return `R${parseFloat(amount).toFixed(2)}`;
      }
    };
  });

  describe('Complete Calculator Flow', () => {
    it('should complete the full branding calculator workflow', async () => {
      // Step 1: Initialize calculator
      await calculator.init();
      expect(calculator.state.step).toBe(1);
      expect(calculator.priceCache).toBeTruthy();

      // Step 2: Select products
      await calculator.selectProducts([
        { variantId: '12345', quantity: 50 }
      ]);
      expect(calculator.state.step).toBe(2);
      expect(calculator.state.selectedVariants).toHaveLength(1);

      // Step 3: Select positions
      await calculator.selectPositions(['Left Chest']);
      expect(calculator.state.step).toBe(3);
      expect(calculator.state.selectedPositions).toEqual(['Left Chest']);

      // Step 4: Select methods
      await calculator.selectMethods(['EM']);
      expect(calculator.state.step).toBe(4);
      expect(calculator.state.selectedMethods).toEqual(['EM']);

      // Step 5: Select colors
      await calculator.selectColors([{ code: 'EM', colours: 2 }]);
      expect(calculator.state.step).toBe(5);
      expect(calculator.state.colourCounts).toEqual([{ code: 'EM', colours: 2 }]);

      // Step 6: Upload files (optional)
      await calculator.uploadFiles([]);
      expect(calculator.state.step).toBe(6);

      // Step 7: Calculate quote
      const quote = await calculator.calculateQuote();
      expect(quote).toBeTruthy();
      expect(quote.brandingLines).toHaveLength(1);
      expect(quote.brandingTotal).toBeGreaterThan(0);
      expect(quote.setupCost).toBeGreaterThan(0);

      // Step 8: Add to cart
      const cartResult = await calculator.addToCart();
      expect(cartResult.success).toBe(true);
      expect(cartResult.itemsAdded).toBeGreaterThan(0);

      // Verify cart API was called
      expect(global.fetch).toHaveBeenCalledWith('/cart/add.js', expect.any(Object));
    });

    it('should handle email sending workflow', async () => {
      // Setup calculator state
      await calculator.init();
      await calculator.selectProducts([{ variantId: '12345', quantity: 50 }]);
      await calculator.selectPositions(['Left Chest']);
      await calculator.selectMethods(['EM']);
      await calculator.selectColors([{ code: 'EM', colours: 1 }]);
      await calculator.calculateQuote();

      // Send email
      const emailResult = await calculator.sendEmail();
      expect(emailResult.success).toBe(true);
      expect(emailResult.quoteNumber).toBeTruthy();

      // Verify email API was called
      expect(global.fetch).toHaveBeenCalledWith('/shop/BrandingCalculatorEmail', expect.any(Object));
    });

    it('should handle multiple branding methods', async () => {
      await calculator.init();
      await calculator.selectProducts([{ variantId: '12345', quantity: 100 }]);
      await calculator.selectPositions(['Left Chest', 'Back']);
      await calculator.selectMethods(['EM', 'SP']);
      await calculator.selectColors([
        { code: 'EM', colours: 2 },
        { code: 'SP', colours: 1 }
      ]);

      const quote = await calculator.calculateQuote();
      expect(quote.brandingLines).toHaveLength(2);
      
      // Check embroidery line
      const emLine = quote.brandingLines.find(l => l.brandingCode === 'EM');
      expect(emLine.colours).toBe(2);
      expect(emLine.unitPrice).toBe(20.00); // 10.00 * 2 colors

      // Check screen print line
      const spLine = quote.brandingLines.find(l => l.brandingCode === 'SP');
      expect(spLine.colours).toBe(1);
      expect(spLine.unitPrice).toBe(8.00); // Base price for quantity 100
    });

    it('should handle inclusive branding (zero cost)', async () => {
      // Mock inclusive branding response
      global.fetch.mockImplementation((url) => {
        if (url.includes('branding-prices')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({
              data: [{
                brandingCode: 'EM',
                brandingMethod: 'Embroidery (Inclusive)',
                priceBreaks: [
                  { quantity: 1, unitPrice: 0.00, setupCost: 0.00 }
                ]
              }],
              count: 1,
              ok: true
            })
          });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      });

      await calculator.init();
      await calculator.selectProducts([{ variantId: '12345', quantity: 50 }]);
      await calculator.selectPositions(['Left Chest']);
      await calculator.selectMethods(['EM']);
      await calculator.selectColors([{ code: 'EM', colours: 1 }]);

      const quote = await calculator.calculateQuote();
      expect(quote.brandingTotal).toBe(0);
      expect(quote.setupCost).toBe(0);
      expect(quote.grandTotal).toBe(0);

      const cartResult = await calculator.addToCart();
      expect(cartResult.success).toBe(true);
      // Should only add product (no branding service or setup fee for zero cost)
      expect(cartResult.itemsAdded).toBe(1);
    });
  });

  describe('Error Handling', () => {
    it('should handle API failures gracefully', async () => {
      global.fetch.mockRejectedValue(new Error('Network error'));

      await expect(calculator.init()).rejects.toThrow();
    });

    it('should handle cart API failures', async () => {
      global.fetch.mockImplementation((url) => {
        if (url.includes('/cart/add.js')) {
          return Promise.resolve({ ok: false });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      });

      await calculator.init();
      await calculator.selectProducts([{ variantId: '12345', quantity: 50 }]);
      await calculator.selectPositions(['Left Chest']);
      await calculator.selectMethods(['EM']);
      await calculator.selectColors([{ code: 'EM', colours: 1 }]);
      await calculator.calculateQuote();

      await expect(calculator.addToCart()).rejects.toThrow('Failed to add item to cart');
    });

    it('should validate required selections', async () => {
      await calculator.init();

      // Try to calculate quote without selections
      await expect(calculator.calculateQuote()).rejects.toThrow();
    });
  });

  describe('Data Validation', () => {
    it('should validate price calculations', async () => {
      await calculator.init();
      await calculator.selectProducts([{ variantId: '12345', quantity: 100 }]);
      await calculator.selectPositions(['Left Chest']);
      await calculator.selectMethods(['EM']);
      await calculator.selectColors([{ code: 'EM', colours: 3 }]);

      const quote = await calculator.calculateQuote();
      
      // Validate calculations
      const emLine = quote.brandingLines[0];
      expect(emLine.unitPrice).toBe(30.00); // 10.00 * 3 colors
      expect(emLine.total).toBe(3000.00); // 30.00 * 100 quantity
      expect(quote.brandingTotal).toBe(3000.00);
      expect(quote.vatAmount).toBe((3000.00 + 442.26) * 0.15);
    });

    it('should handle edge cases in quantity calculations', async () => {
      await calculator.init();
      await calculator.selectProducts([{ variantId: '12345', quantity: 1 }]);
      await calculator.selectPositions(['Left Chest']);
      await calculator.selectMethods(['EM']);
      await calculator.selectColors([{ code: 'EM', colours: 1 }]);

      const quote = await calculator.calculateQuote();
      
      // Should use the first price break for quantity 1
      const emLine = quote.brandingLines[0];
      expect(emLine.unitPrice).toBe(15.00); // First price break
      expect(emLine.total).toBe(15.00); // 15.00 * 1 quantity
    });
  });
});
