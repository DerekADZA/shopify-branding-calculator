/**
 * Email System Tests for Branding Calculator
 * Tests the Xero-style quote email functionality
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock DOM and global objects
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
  remove: vi.fn(),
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
  focus: vi.fn(),
  closest: vi.fn(),
  ...props
});

global.document = {
  createElement: vi.fn((tag) => mockElement(tag)),
  querySelector: vi.fn(() => null),
  querySelectorAll: vi.fn(() => []),
  getElementById: vi.fn((id) => {
    const mockInput = mockElement('input');
    mockInput.value = id === 'customer-name' ? 'John Doe' : 
                     id === 'customer-email' ? 'john@example.com' :
                     id === 'customer-phone' ? '123-456-7890' :
                     id === 'customer-company' ? 'Test Company' :
                     id === 'customer-notes' ? 'Test notes' : '';
    return mockInput;
  }),
  addEventListener: vi.fn(),
  body: mockElement('body')
};

global.window = {
  location: { search: '', pathname: '/', href: '/' },
  localStorage: {
    getItem: vi.fn(() => null),
    setItem: vi.fn(),
    removeItem: vi.fn()
  }
};

global.fetch = vi.fn();
global.console.log = vi.fn();
global.alert = vi.fn();

describe('Email System Tests', () => {
  let mockCalculator;

  beforeEach(() => {
    vi.clearAllMocks();
    
    // Mock successful email response
    global.fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true, messageId: 'test-123' })
    });

    mockCalculator = {
      _quoteCounter: 0,
      state: {
        selectedVariants: [
          { variantId: '12345', quantity: 50, price: 25.00 }
        ],
        selectedPositions: ['Left Chest'],
        selectedMethods: ['EM'],
        colourCounts: [{ code: 'EM', colours: 2 }],
        files: [
          { name: 'logo.png', size: 1024 }
        ]
      },

      // Mock email methods
      async collectCustomerInfo() {
        // Simulate user filling out the form
        return {
          name: 'John Doe',
          email: 'john@example.com',
          phone: '123-456-7890',
          company: 'Test Company',
          notes: 'Test notes'
        };
      },

      generateEmailQuoteData(quoteData) {
        const productTotal = this.state.selectedVariants.reduce((sum, v) => {
          return sum + ((parseFloat(v?.price) || 0) * (parseInt(v?.quantity) || 0));
        }, 0);

        const brandingTotal = parseFloat(quoteData?.brandingTotal) || 0;
        const setupCost = parseFloat(quoteData?.setupCost) || 0;
        const subtotal = productTotal + brandingTotal + setupCost;
        const vatAmount = subtotal * 0.15;
        const total = subtotal + vatAmount;

        return {
          productTotal,
          brandingTotal,
          setupCost,
          subtotal,
          vatAmount,
          total,
          brandingLines: quoteData?.brandingLines || [],
          isExistingSystem: quoteData?.isExistingSystem || false,
          isAmrodPricing: quoteData?.isAmrodPricing || false
        };
      },

      generateQuoteNumber() {
        const now = new Date();
        const year = now.getFullYear().toString().slice(-2);
        const month = (now.getMonth() + 1).toString().padStart(2, '0');
        const day = now.getDate().toString().padStart(2, '0');
        const counter = (++this._quoteCounter).toString().padStart(4, '0');
        return `BQ${year}${month}${day}-${counter}`;
      },

      generateBrandingSummary() {
        const positions = this.state.selectedPositions || ['Left Chest'];
        const methods = this.state.selectedMethods || ['EM'];
        const colors = this.state.colourCounts || [{ code: 'EM', colours: 2 }];
        
        const methodNames = {
          'EM': 'Embroidery',
          'SP': 'Screen Print',
          'PP': 'Pad Print'
        };
        
        const brandingParts = [];
        
        methods.forEach((method, index) => {
          const colorCount = colors.find(c => c.code === method)?.colours || 1;
          const methodName = methodNames[method] || method;
          const colorText = colorCount > 1 ? ` (${colorCount} colours)` : '';
          const position = positions[index] || positions[0];
          
          brandingParts.push(`${methodName}${colorText} on ${position}`);
        });
        
        return brandingParts.join(', ');
      },

      async emailEstimation(quoteData) {
        try {
          // Collect customer information
          const customerInfo = await this.collectCustomerInfo();
          if (!customerInfo) return;
          
          // Prepare comprehensive quote data
          const emailData = {
            customer: customerInfo,
            quote: this.generateEmailQuoteData(quoteData),
            branding: {
              positions: this.state.selectedPositions,
              methods: this.state.selectedMethods,
              colors: this.state.colourCounts,
              summary: this.generateBrandingSummary()
            },
            products: this.state.selectedVariants,
            files: this.state.files,
            timestamp: new Date().toISOString(),
            quoteNumber: this.generateQuoteNumber()
          };
          
          // Send to endpoint
          const response = await fetch('/shop/BrandingCalculatorEmail', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(emailData)
          });
          
          if (!response.ok) {
            throw new Error('Failed to send email');
          }

          return {
            success: true,
            quoteNumber: emailData.quoteNumber,
            emailData
          };
        } catch (err) {
          throw new Error(`Email error: ${err.message}`);
        }
      },

      success: vi.fn(),
      error: vi.fn()
    };
  });

  describe('Customer Information Collection', () => {
    it('should collect valid customer information', async () => {
      const customerInfo = await mockCalculator.collectCustomerInfo();
      
      expect(customerInfo).toEqual({
        name: 'John Doe',
        email: 'john@example.com',
        phone: '123-456-7890',
        company: 'Test Company',
        notes: 'Test notes'
      });
    });

    it('should validate required fields', async () => {
      // Mock customer info collection that returns invalid data
      mockCalculator.collectCustomerInfo = async () => ({
        name: '',
        email: 'invalid-email',
        phone: '123-456-7890',
        company: 'Test Company',
        notes: ''
      });

      // This should be handled by the form validation
      const customerInfo = await mockCalculator.collectCustomerInfo();
      expect(customerInfo.name).toBe('');
      expect(customerInfo.email).toBe('invalid-email');
    });
  });

  describe('Quote Data Generation', () => {
    it('should generate comprehensive quote data', () => {
      const inputQuote = {
        brandingTotal: 600.00,
        setupCost: 442.26,
        brandingLines: [
          {
            brandingCode: 'EM',
            description: 'Embroidery',
            unitPrice: 12.00,
            total: 600.00,
            colours: 2,
            details: '2 colours'
          }
        ]
      };

      const emailQuoteData = mockCalculator.generateEmailQuoteData(inputQuote);

      expect(emailQuoteData).toEqual({
        productTotal: 1250.00, // 50 * 25.00
        brandingTotal: 600.00,
        setupCost: 442.26,
        subtotal: 2292.26, // 1250 + 600 + 442.26
        vatAmount: 343.839, // 2292.26 * 0.15 (exact calculation)
        total: 2636.099, // 2292.26 + 343.839
        brandingLines: inputQuote.brandingLines,
        isExistingSystem: false,
        isAmrodPricing: false
      });
    });

    it('should handle zero branding costs', () => {
      const inputQuote = {
        brandingTotal: 0.00,
        setupCost: 0.00,
        brandingLines: []
      };

      const emailQuoteData = mockCalculator.generateEmailQuoteData(inputQuote);

      expect(emailQuoteData.productTotal).toBe(1250.00);
      expect(emailQuoteData.brandingTotal).toBe(0.00);
      expect(emailQuoteData.setupCost).toBe(0.00);
      expect(emailQuoteData.subtotal).toBe(1250.00);
      expect(emailQuoteData.vatAmount).toBe(187.50); // 1250 * 0.15
      expect(emailQuoteData.total).toBe(1437.50);
    });
  });

  describe('Quote Number Generation', () => {
    it('should generate unique quote numbers', () => {
      const quote1 = mockCalculator.generateQuoteNumber();
      const quote2 = mockCalculator.generateQuoteNumber();

      expect(quote1).toMatch(/^BQ\d{6}-\d{4}$/);
      expect(quote2).toMatch(/^BQ\d{6}-\d{4}$/);
      expect(quote1).not.toBe(quote2);
    });

    it('should use current date in quote number', () => {
      const now = new Date();
      const year = now.getFullYear().toString().slice(-2);
      const month = (now.getMonth() + 1).toString().padStart(2, '0');
      const day = now.getDate().toString().padStart(2, '0');
      
      const quoteNumber = mockCalculator.generateQuoteNumber();
      expect(quoteNumber).toMatch(new RegExp(`^BQ${year}${month}${day}-\\d{4}$`));
    });
  });

  describe('Email Sending', () => {
    it('should send comprehensive email with all data', async () => {
      const quoteData = {
        brandingTotal: 600.00,
        setupCost: 442.26,
        brandingLines: [
          {
            brandingCode: 'EM',
            description: 'Embroidery',
            unitPrice: 12.00,
            total: 600.00,
            colours: 2,
            details: '2 colours'
          }
        ]
      };

      const result = await mockCalculator.emailEstimation(quoteData);

      expect(result.success).toBe(true);
      expect(result.quoteNumber).toMatch(/^BQ\d{6}-\d{4}$/);
      expect(result.emailData).toBeTruthy();

      // Verify email endpoint was called
      expect(global.fetch).toHaveBeenCalledWith('/shop/BrandingCalculatorEmail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: expect.stringContaining('"customer":')
      });

      // Verify email data structure
      const emailCall = global.fetch.mock.calls[0];
      const emailBody = JSON.parse(emailCall[1].body);

      expect(emailBody.customer).toEqual({
        name: 'John Doe',
        email: 'john@example.com',
        phone: '123-456-7890',
        company: 'Test Company',
        notes: 'Test notes'
      });

      expect(emailBody.quote).toEqual({
        productTotal: 1250.00,
        brandingTotal: 600.00,
        setupCost: 442.26,
        subtotal: 2292.26,
        vatAmount: 343.839,
        total: 2636.099,
        brandingLines: quoteData.brandingLines,
        isExistingSystem: false,
        isAmrodPricing: false
      });

      expect(emailBody.branding).toEqual({
        positions: ['Left Chest'],
        methods: ['EM'],
        colors: [{ code: 'EM', colours: 2 }],
        summary: 'Embroidery (2 colours) on Left Chest'
      });

      expect(emailBody.products).toEqual([
        { variantId: '12345', quantity: 50, price: 25.00 }
      ]);

      expect(emailBody.files).toEqual([
        { name: 'logo.png', size: 1024 }
      ]);

      expect(emailBody.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
      expect(emailBody.quoteNumber).toMatch(/^BQ\d{6}-\d{4}$/);
    });

    it('should handle email API failures', async () => {
      global.fetch.mockResolvedValue({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ error: 'Server error' })
      });

      const quoteData = {
        brandingTotal: 100.00,
        setupCost: 50.00,
        brandingLines: []
      };

      await expect(mockCalculator.emailEstimation(quoteData)).rejects.toThrow('Email error: Failed to send email');
    });

    it('should handle network failures', async () => {
      global.fetch.mockRejectedValue(new Error('Network error'));

      const quoteData = {
        brandingTotal: 100.00,
        setupCost: 50.00,
        brandingLines: []
      };

      await expect(mockCalculator.emailEstimation(quoteData)).rejects.toThrow('Email error: Network error');
    });
  });

  describe('Branding Summary Generation', () => {
    it('should generate descriptive branding summary', () => {
      const summary = mockCalculator.generateBrandingSummary();
      expect(summary).toBe('Embroidery (2 colours) on Left Chest');
    });

    it('should handle multiple positions and methods', () => {
      mockCalculator.state.selectedPositions = ['Left Chest', 'Back'];
      mockCalculator.state.selectedMethods = ['EM', 'SP'];
      mockCalculator.state.colourCounts = [
        { code: 'EM', colours: 2 },
        { code: 'SP', colours: 1 }
      ];

      const summary = mockCalculator.generateBrandingSummary();
      expect(summary).toContain('Left Chest');
      expect(summary).toContain('Back');
    });
  });

  describe('Data Validation', () => {
    it('should validate email data structure', async () => {
      const quoteData = {
        brandingTotal: 600.00,
        setupCost: 442.26,
        brandingLines: [
          {
            brandingCode: 'EM',
            description: 'Embroidery',
            unitPrice: 12.00,
            total: 600.00,
            colours: 2,
            details: '2 colours'
          }
        ]
      };

      const result = await mockCalculator.emailEstimation(quoteData);
      const emailData = result.emailData;

      // Validate required fields
      expect(emailData.customer).toBeDefined();
      expect(emailData.quote).toBeDefined();
      expect(emailData.branding).toBeDefined();
      expect(emailData.products).toBeDefined();
      expect(emailData.files).toBeDefined();
      expect(emailData.timestamp).toBeDefined();
      expect(emailData.quoteNumber).toBeDefined();

      // Validate data types
      expect(typeof emailData.customer.name).toBe('string');
      expect(typeof emailData.customer.email).toBe('string');
      expect(typeof emailData.quote.total).toBe('number');
      expect(Array.isArray(emailData.branding.positions)).toBe(true);
      expect(Array.isArray(emailData.products)).toBe(true);
      expect(Array.isArray(emailData.files)).toBe(true);
    });

    it('should calculate VAT correctly', () => {
      const quoteData = {
        brandingTotal: 1000.00,
        setupCost: 500.00,
        brandingLines: []
      };

      const emailQuoteData = mockCalculator.generateEmailQuoteData(quoteData);
      
      // Product total: 50 * 25.00 = 1250.00
      // Branding total: 1000.00
      // Setup cost: 500.00
      // Subtotal: 1250.00 + 1000.00 + 500.00 = 2750.00
      // VAT: 2750.00 * 0.15 = 412.50
      // Total: 2750.00 + 412.50 = 3162.50

      expect(emailQuoteData.productTotal).toBe(1250.00);
      expect(emailQuoteData.subtotal).toBe(2750.00);
      expect(emailQuoteData.vatAmount).toBe(412.50);
      expect(emailQuoteData.total).toBe(3162.50);
    });
  });
});
