/**
 * Branding Calculator Mobile Enhancement v2.0
 * Senior-level implementation with proper architecture
 * 
 * Features:
 * - CSS conflict resolution
 * - Data preservation and extraction
 * - Error handling and logging
 * - Performance optimization
 * - Modular design
 */

class BrandingCalculatorMobileEnhancer {
  constructor() {
    this.config = {
      mobileBreakpoint: 768,
      debounceDelay: 250,
      retryAttempts: 3,
      retryDelay: 500
    };
    
    this.state = {
      isInitialized: false,
      isEnhancing: false,
      enhancedElements: new Set(),
      originalData: new Map()
    };
    
    this.utils = {
      isMobile: () => window.innerWidth <= this.config.mobileBreakpoint,
      debounce: this.debounce.bind(this),
      log: this.log.bind(this),
      extractData: this.extractElementData.bind(this)
    };
    
    this.init();
  }
  
  /**
   * Initialize the enhancer with proper error handling
   */
  async init() {
    try {
      await this.waitForBrandingCalculator();
      this.setupMobileCSS();
      this.interceptQuoteRendering();
      this.setupEventListeners();
      this.enhanceExistingQuotes();
      this.state.isInitialized = true;
      this.utils.log('Mobile enhancer initialized successfully', 'success');
    } catch (error) {
      this.utils.log('Failed to initialize mobile enhancer', 'error', error);
    }
  }
  
  /**
   * Wait for BrandingCalculator with retry logic
   */
  waitForBrandingCalculator() {
    return new Promise((resolve, reject) => {
      let attempts = 0;
      
      const check = () => {
        if (window.BrandingCalculator) {
          resolve();
        } else if (attempts < this.config.retryAttempts) {
          attempts++;
          setTimeout(check, this.config.retryDelay);
        } else {
          reject(new Error('BrandingCalculator not found after retries'));
        }
      };
      
      check();
    });
  }
  
  /**
   * Add mobile-specific CSS that works with existing styles
   */
  setupMobileCSS() {
    const existingStyle = document.getElementById('bc-mobile-enhancements');
    if (existingStyle) existingStyle.remove();
    
    const style = document.createElement('style');
    style.id = 'bc-mobile-enhancements';
    style.textContent = `
      /* Desktop and Mobile fixes for better naming and layout */
      
      /* Make mobile calculator wider */
      @media (max-width: ${this.config.mobileBreakpoint}px) {
        .bc-modal {
          max-width: 95% !important;
          width: 95% !important;
          margin: 0 auto !important;
        }
        
        #branding-calculator .bc-modal {
          max-width: 95% !important;
          width: 95% !important;
        }
      }
      
      /* Mobile-specific overrides with high specificity */
      @media (max-width: ${this.config.mobileBreakpoint}px) {
        
        /* Quote container improvements with better spacing */
        #quote-container {
          padding: 0 !important;
        }
        
        #quote-container .quote-section {
          margin-bottom: 24px !important;
        }
        
        #quote-container .quote-section h4 {
          font-size: 1.1rem !important;
          font-weight: 600 !important;
          margin-bottom: 16px !important;
          color: #2c3e50 !important;
          padding-bottom: 8px !important;
          border-bottom: 2px solid #e9ecef !important;
        }
        
        #quote-container .quote-line {
          display: block !important;
          flex-direction: column !important;
          gap: 0 !important;
          padding: 20px !important;
          margin-bottom: 16px !important;
          border-radius: 12px !important;
          box-shadow: 0 4px 12px rgba(0,0,0,0.08) !important;
          border: 1px solid rgba(0,0,0,0.06) !important;
          background: #ffffff !important;
        }
        
        /* Product lines get special styling */
        #quote-container .quote-line.product-line {
          background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%) !important;
          border: 1px solid #dee2e6 !important;
        }
        
        /* Branding lines styling */
        #quote-container .quote-line.branding-line {
          background: rgba(0, 123, 255, 0.02) !important;
          border: 1px solid rgba(0, 123, 255, 0.1) !important;
        }
        
        /* Setup lines styling */
        #quote-container .quote-line.setup-line {
          background: rgba(255, 193, 7, 0.02) !important;
          border: 1px solid rgba(255, 193, 7, 0.2) !important;
        }
        
        /* Mobile quote header layout */
        .bc-mobile-header {
          display: flex !important;
          justify-content: space-between !important;
          align-items: flex-start !important;
          margin-bottom: 16px !important;
          gap: 16px !important;
        }
        
        /* Mobile product info */
        .bc-mobile-product-info {
          flex: 1 !important;
          min-width: 0 !important;
        }
        
        .bc-mobile-product-title {
          font-weight: 700 !important;
          color: #2c3e50 !important;
          font-size: 1.1rem !important;
          line-height: 1.3 !important;
          margin: 0 0 6px 0 !important;
          overflow: hidden !important;
          text-overflow: ellipsis !important;
          display: -webkit-box !important;
          -webkit-line-clamp: 2 !important;
          -webkit-box-orient: vertical !important;
        }
        
        .bc-mobile-product-type {
          font-size: 0.85rem !important;
          color: #6c757d !important;
          margin: 0 !important;
          font-weight: 500 !important;
          text-transform: capitalize !important;
        }
        
        /* Mobile total display */
        .bc-mobile-total {
          background: rgba(40, 167, 69, 0.1) !important;
          padding: 8px 12px !important;
          border-radius: 6px !important;
          text-align: center !important;
          min-width: fit-content !important;
        }
        
        .bc-mobile-total-amount {
          font-weight: 700 !important;
          color: #28a745 !important;
          font-size: 1.1rem !important;
          line-height: 1 !important;
        }
        
        .bc-mobile-total-label {
          font-size: 0.7rem !important;
          color: #28a745 !important;
          opacity: 0.8 !important;
          margin-top: 2px !important;
        }
        
        /* Mobile details footer */
        .bc-mobile-details {
          display: flex !important;
          justify-content: space-between !important;
          align-items: center !important;
          padding: 12px 16px !important;
          background: rgba(255, 255, 255, 0.8) !important;
          border-radius: 8px !important;
          font-size: 0.9rem !important;
          border-top: 1px solid rgba(0,0,0,0.08) !important;
          margin-top: 4px !important;
        }
        
        .bc-mobile-quantity {
          font-weight: 600 !important;
          color: #495057 !important;
        }
        
        .bc-mobile-unit-price {
          font-weight: 600 !important;
          color: #495057 !important;
        }
        
        /* Hide original elements on mobile */
        #quote-container .quote-line .line-quantity,
        #quote-container .quote-line .line-unit-price {
          display: none !important;
        }
      }
    `;
    
    document.head.appendChild(style);
  }
  
  /**
   * Intercept quote rendering to enhance on creation
   */
  interceptQuoteRendering() {
    const BC = window.BrandingCalculator;
    if (!BC.renderEnhancedQuote) return;
    
    const originalRender = BC.renderEnhancedQuote;
    BC.renderEnhancedQuote = (quoteData) => {
      const result = originalRender.call(BC, quoteData);
      
      // Enhance after rendering with preserved data
      setTimeout(() => {
        this.enhanceQuoteWithData(quoteData);
      }, 100);
      
      return result;
    };
  }
  
  /**
   * Branding code to user-friendly name mapping
   */
  getBrandingMethodName(code) {
    const brandingMethods = {
      // Screen Printing variants
      'SA': 'Screen Print',
      'SB': 'Screen Print',
      'SC': 'Screen Print', 
      'SP': 'Screen Print',
      'SW': 'Screen Print',
      
      // Embroidery variants
      'EM': 'Embroidery',
      'EMB': 'Embroidery',
      
      // Pad Printing variants
      'PA': 'Pad Print',
      'PB': 'Pad Print',
      'PC': 'Pad Print',
      'PP': 'Pad Print',
      'PW': 'Pad Print',
      
      // Laser Engraving variants
      'LA': 'Laser Engraving',
      'LB': 'Laser Engraving',
      'LC': 'Laser Engraving',
      'LE': 'Laser Engraving',
      'LG': 'Laser Engraving',
      'LS': 'Laser Engraving',
      
      // Digital Printing variants
      'DA': 'Digital Print',
      'DB': 'Digital Print',
      'DC': 'Digital Print',
      'DP': 'Digital Print',
      'DT': 'Digital Transfer',
      'DTG': 'Direct to Garment',
      'SUB': 'Sublimation',
      
      // Hot Stamping
      'HS': 'Hot Stamp',
      
      // Vinyl
      'VI': 'Vinyl Application',
      'VIN': 'Vinyl Cut',
      
      // Others
      'BOS': 'Embossed',
      'BOSS': 'Embossed',
      'FL': 'Foil Stamp',
      'EN': 'Engraving',
      'ET': 'Etching'
    };
    
    // Extract base code (first 2-3 characters before any numbers/suffixes)
    const baseCode = code.toUpperCase().match(/^([A-Z]+)/)?.[1] || code;
    
    return brandingMethods[baseCode] || brandingMethods[code.toUpperCase()] || 'Custom Branding';
  }
  
  /**
   * Get actual product title from BrandingCalculator state or DOM
   */
  getActualProductTitle() {
    // Try multiple sources for the product title, excluding variant names
    const sources = [
      // 1. BrandingCalculator product data (most accurate for our context)
      () => {
        // Check if BrandingCalculator has product data
        const bcState = window.BrandingCalculator?.state;
        if (bcState?.product?.productName) {
          return bcState.product.productName;
        }
        
        // Check branding calculator metafield data
        const metafieldScript = document.querySelector('script[data-metafield="amrod.brandings"]');
        if (metafieldScript) {
          try {
            const brandingData = JSON.parse(metafieldScript.textContent);
            if (brandingData?.productName && !this.isVariantName(brandingData.productName)) {
              return brandingData.productName;
            }
          } catch (e) {}
        }
      },
      
      // 2. Shopify global product data (reliable for standard products)
      () => window.product?.title || window.meta?.product?.title,
      
      // 3. Page title from URL (convert kebab-case to title) - often most reliable
      () => {
        const urlPath = window.location.pathname;
        const productSlug = urlPath.split('/').pop();
        if (productSlug && productSlug !== 'products') {
          // Convert "okiyo-moshi-glass-bamboo-lunch-box" to "Okiyo Moshi Glass Bamboo Lunch Box"
          return productSlug
            .split('-')
            .map(word => word.charAt(0).toUpperCase() + word.slice(1))
            .join(' ');
        }
      },
      
      // 4. JSON-LD structured data
      () => {
        const scripts = document.querySelectorAll('script[type="application/ld+json"]');
        for (const script of scripts) {
          try {
            const data = JSON.parse(script.textContent);
            if (data.name && !this.isVariantName(data.name)) {
              return data.name;
            }
            if (data.product?.name && !this.isVariantName(data.product.name)) {
              return data.product.name;
            }
          } catch (e) {}
        }
      },
      
      // 5. Meta tags (but filter out variant names)
      () => {
        const ogTitle = document.querySelector('meta[property="og:title"]')?.content;
        if (ogTitle && !this.isVariantName(ogTitle)) {
          return ogTitle.split('|')[0].split('-')[0].trim();
        }
      },
      
      // 6. Document title (cleaned and filtered)
      () => {
        const title = document.title;
        if (title && !title.toLowerCase().includes('branding')) {
          const cleanTitle = title.split('|')[0].split('-')[0].trim();
          if (!this.isVariantName(cleanTitle)) {
            return cleanTitle;
          }
        }
      },
      
      // 7. Look for product title in DOM elements
      () => {
        const selectors = [
          'h1.product__title', 
          '.product-title', 
          '.product-name', 
          'h1[data-product-title]',
          '.product-info h1',
          '.product-details h1'
        ];
        
        for (const selector of selectors) {
          const element = document.querySelector(selector);
          const text = element?.textContent?.trim();
          if (text && !this.isVariantName(text) && !text.toLowerCase().includes('branding')) {
            return text;
          }
        }
      }
    ];
    
    // Try each source until we find a valid title
    for (const getTitle of sources) {
      try {
        const title = getTitle();
        if (title && title.length > 3 && !this.isVariantName(title)) {
          this.utils.log(`Found product title: "${title}"`, 'info');
          return title;
        }
      } catch (e) {
        // Continue to next source
      }
    }
    
    this.utils.log('Could not find product title, using fallback', 'warning');
    return 'Product';
  }
  
  /**
   * Check if a string looks like a variant name (color, size, etc.)
   */
  isVariantName(text) {
    if (!text || typeof text !== 'string') return false;
    
    const cleanText = text.trim();
    
    // Common variant patterns based on Amrod data structure
    const variantPatterns = [
      /^[A-Z]{2,15}$/, // All caps 2-15 characters (NATURAL, BLACK, GREY, NAVY, RED)
      /^(Small|Medium|Large|XL|XXL|S|M|L)$/i, // Size variants
      /^[A-Z]+ (Product|Variant)$/i, // "NATURAL Product"
      /^\d+$/, // Just numbers
      /^(Product|Variant|Item)$/i, // Generic terms
      /^(BLACK|GREY|GRAY|WHITE|RED|BLUE|GREEN|YELLOW|ORANGE|PURPLE|PINK|BROWN|NAVY|NATURAL)$/i, // Common colors
      /^(XS|S|M|L|XL|XXL|XXXL|\d+XL)$/i, // Size codes
      /^[A-Z]{1,3}$/ // Short color codes (BL, GY, N, R, etc.)
    ];
    
    // Check if it's a typical variant color/size from Amrod structure
    const commonVariantNames = [
      'NATURAL', 'BLACK', 'GREY', 'GRAY', 'WHITE', 'RED', 'BLUE', 'GREEN', 
      'YELLOW', 'ORANGE', 'PURPLE', 'PINK', 'BROWN', 'NAVY', 'BEIGE',
      'SMALL', 'MEDIUM', 'LARGE', 'EXTRA LARGE'
    ];
    
    if (commonVariantNames.includes(cleanText.toUpperCase())) {
      return true;
    }
    
    return variantPatterns.some(pattern => pattern.test(cleanText));
  }

  /**
   * Extract and preserve data from elements before modification
   */
  extractElementData(element) {
    const data = {
      productTitle: '',
      productType: '',
      variantInfo: '',
      brandingService: '',
      brandingDetails: '',
      quantity: '',
      unitPrice: '',
      total: '',
      lineType: ''
    };
    
    // Determine line type
    if (element.classList.contains('product-line')) {
      data.lineType = 'product';
    } else if (element.classList.contains('branding-line')) {
      data.lineType = 'branding';
    } else if (element.classList.contains('setup-line')) {
      data.lineType = 'setup';
    }
    
    // Extract title and description
    const titleEl = element.querySelector('.line-title');
    const detailsEl = element.querySelector('.line-details');
    
    if (titleEl) {
      const titleText = titleEl.textContent.trim();
      
      if (data.lineType === 'product') {
        // For products, get actual product name and extract variant from title
        data.productTitle = this.getActualProductTitle();
        
        // Extract variant info from the line title (e.g., "NATURAL" from "NATURAL Product")
        const variantMatch = titleText.match(/^([A-Z]+(?:\s+[A-Z]+)*)/);
        data.variantInfo = variantMatch ? variantMatch[1] : null;
      } else if (data.lineType === 'branding') {
        // For branding, convert code to friendly name
        data.brandingService = this.getBrandingMethodName(titleText);
      } else {
        data.brandingService = titleText || 'Service';
      }
    }
    
    if (detailsEl) {
      const detailText = detailsEl.textContent.trim();
      
      if (data.lineType === 'product') {
        // For products, use variant info if available, otherwise generic
        if (data.variantInfo) {
          data.productType = data.variantInfo;
        } else {
          data.productType = detailText === 'Product' ? 'Standard' : detailText;
        }
      } else if (data.lineType === 'branding') {
        // Keep branding details (color count, etc.)
        data.brandingDetails = detailText || 'Branding Service';
      } else {
        data.brandingDetails = detailText || 'One-time fee';
      }
    }
    
    // Extract quantity (clean up duplicates)
    const quantityEl = element.querySelector('.line-quantity');
    if (quantityEl) {
      let qtyText = quantityEl.textContent;
      // Remove duplicate "Qty:" and extract number
      qtyText = qtyText.replace(/Qty:\s*Qty:\s*/g, '').replace(/Qty:\s*/g, '');
      const match = qtyText.match(/(\d+)/);
      data.quantity = match ? match[1] : '1';
    }
    
    // Extract unit price
    const unitPriceEl = element.querySelector('.line-unit-price');
    if (unitPriceEl) {
      data.unitPrice = unitPriceEl.textContent.replace(/Unit:\s*/g, '').trim();
    }
    
    // Extract total
    const totalEl = element.querySelector('.line-total');
    if (totalEl) {
      data.total = totalEl.textContent.replace(/Total:\s*/g, '').trim();
    }
    
    return data;
  }
  
  /**
   * Enhanced quote rendering with preserved data
   */
  enhanceQuoteWithData(quoteData) {
    if (this.state.isEnhancing) return;
    
    this.state.isEnhancing = true;
    
    try {
      const quoteContainer = document.querySelector('#quote-container');
      if (!quoteContainer) return;
      
      const quoteLines = quoteContainer.querySelectorAll('.quote-line:not([data-mobile-enhanced])');
      
      quoteLines.forEach((line, index) => {
        try {
          // Extract data before modification
          const data = this.utils.extractData(line);
          this.state.originalData.set(line, data);
          
          // Mark as enhanced
          line.setAttribute('data-mobile-enhanced', 'true');
          this.state.enhancedElements.add(line);
          
          if (this.utils.isMobile()) {
            // Create mobile-optimized content
            const mobileContent = this.createMobileQuoteLine(data);
            
            // Replace content
            line.innerHTML = mobileContent;
          } else {
            // For desktop, just update the text content with better names
            this.updateDesktopQuoteLine(line, data);
          }
          
          this.utils.log(`Enhanced quote line ${index + 1}`, 'info', data);
          
        } catch (error) {
          this.utils.log(`Failed to enhance line ${index + 1}`, 'error', error);
        }
      });
      
    } catch (error) {
      this.utils.log('Failed to enhance quotes', 'error', error);
    } finally {
      this.state.isEnhancing = false;
    }
  }
  
  /**
   * Update desktop quote line with better names (preserves layout)
   */
  updateDesktopQuoteLine(line, data) {
    const titleEl = line.querySelector('.line-title');
    const detailsEl = line.querySelector('.line-details');
    const quantityEl = line.querySelector('.line-quantity');
    
    // Update title with proper name
    if (titleEl) {
      if (data.lineType === 'product') {
        titleEl.textContent = data.productTitle;
      } else if (data.lineType === 'branding') {
        titleEl.textContent = data.brandingService;
      }
    }
    
    // Update details with better description
    if (detailsEl) {
      if (data.lineType === 'product') {
        // Show variant as meta info if available
        detailsEl.textContent = data.productType;
      } else if (data.lineType === 'branding') {
        detailsEl.textContent = data.brandingDetails;
      }
    }
    
    // Fix quantity duplication
    if (quantityEl && quantityEl.textContent.includes('Qty:')) {
      let qtyText = quantityEl.textContent;
      qtyText = qtyText.replace(/Qty:\s*Qty:\s*/g, '').replace(/Qty:\s*/g, '');
      const match = qtyText.match(/(\d+)/);
      if (match) {
        quantityEl.textContent = `Qty: ${match[1]}`;
      }
    }
  }

  /**
   * Create mobile-optimized quote line HTML
   */
  createMobileQuoteLine(data) {
    const isProduct = data.lineType === 'product';
    const isBranding = data.lineType === 'branding';
    const isSetup = data.lineType === 'setup';
    
    // Determine display values with enhanced formatting
    let title = isProduct ? data.productTitle : 
                isBranding ? data.brandingService : 
                'Setup Cost';
    
    let subtitle = isProduct ? data.productType : 
                   isBranding ? data.brandingDetails : 
                   'One-time setup fee';
    
    // Enhance subtitle for branding services to be more descriptive
    if (isBranding && subtitle) {
      // If subtitle is just "1 colour" or similar, make it more descriptive
      if (subtitle.match(/^\d+\s+colou?r/)) {
        subtitle = `${title} • ${subtitle}`;
        title = data.brandingService; // Keep the service name clean
      }
    }
    
    // Clean up unit price display
    const unitPriceDisplay = data.unitPrice ? data.unitPrice.replace(/^R\s*/, 'R ') : '';
    const totalDisplay = data.total ? data.total.replace(/^R\s*/, 'R ') : '';
    
    return `
      <div class="bc-mobile-header">
        <div class="bc-mobile-product-info">
          <h4 class="bc-mobile-product-title">${title}</h4>
          <p class="bc-mobile-product-type">${subtitle}</p>
        </div>
        <div class="bc-mobile-total">
          <div class="bc-mobile-total-amount">${totalDisplay}</div>
          <div class="bc-mobile-total-label">Total</div>
        </div>
      </div>
      ${data.quantity && data.unitPrice && !isSetup ? `
      <div class="bc-mobile-details">
        <span class="bc-mobile-quantity">${data.quantity} ${isBranding ? 'items' : 'units'}</span>
        <span style="color: #999; font-weight: 300;">×</span>
        <span class="bc-mobile-unit-price">${unitPriceDisplay} each</span>
      </div>` : ''}
    `;
  }
  
  /**
   * Enhance existing quotes
   */
  enhanceExistingQuotes() {
    // Enhance quotes for both mobile and desktop
    this.enhanceQuoteWithData();
  }
  
  /**
   * Setup event listeners
   */
  setupEventListeners() {
    // Debounced resize handler
    window.addEventListener('resize', this.utils.debounce(() => {
      // Re-enhance on resize to handle layout changes
      this.enhanceExistingQuotes();
    }, this.config.debounceDelay));
    
    // Observer for dynamic content
    const observer = new MutationObserver((mutations) => {
      const hasQuoteChanges = mutations.some(mutation => {
        return Array.from(mutation.addedNodes).some(node => 
          node.nodeType === Node.ELEMENT_NODE && 
          (node.id === 'quote-container' || 
           node.querySelector && node.querySelector('#quote-container, .quote-line'))
        );
      });
      
      if (hasQuoteChanges && this.utils.isMobile()) {
        setTimeout(() => this.enhanceExistingQuotes(), 150);
      }
    });
    
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }
  
  /**
   * Utility methods
   */
  debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func(...args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  }
  
  log(message, type = 'info', data = null) {
    const prefix = '📱 BC Mobile:';
    const styles = {
      info: 'color: #007bff',
      success: 'color: #28a745',
      warning: 'color: #ffc107',
      error: 'color: #dc3545'
    };
    
    // Debug logging removed for production
  }
  
  /**
   * Public API for debugging
   */
  getState() {
    return {
      config: this.config,
      state: this.state,
      enhancedCount: this.state.enhancedElements.size,
      originalDataCount: this.state.originalData.size
    };
  }
  
  reset() {
    this.state.enhancedElements.forEach(element => {
      element.removeAttribute('data-mobile-enhanced');
    });
    this.state.enhancedElements.clear();
    this.state.originalData.clear();
    this.utils.log('Enhancer reset', 'info');
  }
}

// Initialize when ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    window.BCMobileEnhancer = new BrandingCalculatorMobileEnhancer();
  });
} else {
  window.BCMobileEnhancer = new BrandingCalculatorMobileEnhancer();
}

// Export for debugging
window.BCMobileEnhancer = window.BCMobileEnhancer || null;
