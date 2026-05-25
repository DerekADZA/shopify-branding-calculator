/**
 * Mobile Quote Layout Enhancement Script for Branding Calculator
 * Fixes mobile layout issues and improves UX on mobile devices
 */
(function() {
  'use strict';
  
  // Wait for BrandingCalculator to be available
  function waitForBrandingCalculator(callback) {
    if (typeof window.BrandingCalculator !== 'undefined') {
      callback();
    } else {
      setTimeout(() => waitForBrandingCalculator(callback), 100);
    }
  }
  
  // Function to check if device is mobile
  function isMobile() {
    return window.innerWidth <= 768;
  }
  
  // Enhanced quote rendering for mobile
  function enhanceQuoteForMobile() {
    if (!isMobile()) return;
    
    const quoteContainer = document.querySelector('#quote-container');
    if (!quoteContainer) return;
    
    const quoteLines = quoteContainer.querySelectorAll('.quote-line');
    
    quoteLines.forEach(line => {
      if (line.hasAttribute('data-mobile-enhanced')) return;
      line.setAttribute('data-mobile-enhanced', 'true');
      
      // Apply mobile-optimized styling
      line.style.cssText += `
        display: block !important;
        padding: 12px !important;
        margin-bottom: 10px !important;
        border-radius: 8px !important;
      `;
      
      const description = line.querySelector('.line-description');
      const quantity = line.querySelector('.line-quantity');
      const unitPrice = line.querySelector('.line-unit-price');
      const total = line.querySelector('.line-total');
      
      // Fix duplicate "Qty:" issue
      if (quantity && quantity.textContent.includes('Qty:')) {
        const qtyText = quantity.textContent;
        const cleanText = qtyText.replace(/Qty:\s*Qty:\s*/g, '').replace(/Qty:\s*/g, '');
        const match = cleanText.match(/(\d+)/);
        if (match) {
          quantity.innerHTML = `<span style="font-weight: 600;">${match[1]} units</span>`;
        }
      }
      
      // Reorganize layout for mobile
      if (description && total) {
        // Create mobile-optimized layout
        const mobileLayout = document.createElement('div');
        mobileLayout.innerHTML = `
          <div style="
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            margin-bottom: 8px;
            gap: 12px;
          ">
            <div style="flex: 1; min-width: 0;">
              ${description.innerHTML}
            </div>
            <div style="
              background: rgba(40, 167, 69, 0.1);
              padding: 6px 10px;
              border-radius: 4px;
              text-align: right;
              min-width: fit-content;
            ">
              ${total.innerHTML}
            </div>
          </div>
          ${quantity && unitPrice ? `
          <div style="
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 0.8rem;
            color: #666;
            padding-top: 6px;
            border-top: 1px solid rgba(0,0,0,0.08);
          ">
            <span>${quantity.innerHTML}</span>
            <span>${unitPrice.innerHTML.replace(/Unit:\s*/g, '')}</span>
          </div>` : ''}
        `;
        
        line.innerHTML = '';
        line.appendChild(mobileLayout);
      }
    });
  }
  
  // Initialize mobile enhancements
  function initMobileEnhancements() {
    const BC = window.BrandingCalculator;
    
    // Override quote rendering if method exists
    if (BC.renderEnhancedQuote) {
      const originalRender = BC.renderEnhancedQuote;
      
      BC.renderEnhancedQuote = function(quoteData) {
        const result = originalRender.call(this, quoteData);
        setTimeout(() => enhanceQuoteForMobile(), 100);
        return result;
      };
    }
    
    // Apply to existing quotes
    enhanceQuoteForMobile();
    
    // Monitor for changes
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'childList') {
          const hasQuoteContainer = Array.from(mutation.addedNodes).some(node => 
            node.nodeType === Node.ELEMENT_NODE && 
            (node.id === 'quote-container' || node.querySelector && node.querySelector('#quote-container'))
          );
          
          if (hasQuoteContainer) {
            setTimeout(() => enhanceQuoteForMobile(), 200);
          }
        }
      });
    });
    
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
    
    // Handle resize events
    let resizeTimeout;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(() => {
        if (isMobile()) enhanceQuoteForMobile();
      }, 250);
    });
    
    // Mobile quote enhancements initialized
  }
  
  // Start when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      waitForBrandingCalculator(initMobileEnhancements);
    });
  } else {
    waitForBrandingCalculator(initMobileEnhancements);
  }
})();
