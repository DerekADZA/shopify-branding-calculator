// services/branding/quoteCalc.js - Updated for multi-variant support

const quoteCalc = {
  async calculateMultiVariantQuote({ selectedVariants, totalQuantity, positions, methods, priceCache }) {
    const lines = [];
    let productTotal = 0;
    let brandingTotal = 0;

    // Add product lines
    selectedVariants.forEach(variant => {
      const lineTotal = variant.price * variant.quantity;
      lines.push({
        type: 'product',
        description: variant.title,
        qty: variant.quantity,
        unitPrice: variant.price,
        total: lineTotal
      });
      productTotal += lineTotal;
    });

    // Calculate branding costs
    const brandingBreakdown = [];
    
    for (const method of methods) {
      const brandingCode = method.brandingCode;
      const colours = method.colours || 1;
      
      // Find price data for this branding code
      const priceData = priceCache.find(p => p.brandingCode === brandingCode);
      if (!priceData) {
        console.warn(`No price data found for branding code: ${brandingCode}`);
        continue;
      }

      // Find the right quantity break for total quantity
      const quantityBreak = this.findQuantityBreak(priceData.data || [], totalQuantity);
      if (!quantityBreak) {
        console.warn(`No quantity break found for ${brandingCode} with qty ${totalQuantity}`);
        continue;
      }

      // Calculate setup fee (one-time per method)
      const setupFee = parseFloat(quantityBreak.setup || 0);
      
      // Calculate unit cost per piece
      let unitCost = parseFloat(quantityBreak.unit || 0);
      
      // Apply colour multiplier if applicable
      if (colours > 1) {
        // Most branding methods charge extra for additional colours
        const colourMultiplier = this.getColourMultiplier(brandingCode, colours);
        unitCost *= colourMultiplier;
      }

      // Total cost for this method
      const methodTotal = setupFee + (unitCost * totalQuantity);
      
      // Add to lines
      const description = `${priceData.brandingMethod || brandingCode} (${positions.join(', ')}) - ${colours} colour${colours > 1 ? 's' : ''}`;
      
      if (setupFee > 0) {
        lines.push({
          type: 'branding',
          description: `${description} - Setup Fee`,
          qty: 1,
          unitPrice: setupFee,
          total: setupFee
        });
      }

      if (unitCost > 0) {
        lines.push({
          type: 'branding',
          description: `${description} - Unit Cost`,
          qty: totalQuantity,
          unitPrice: unitCost,
          total: unitCost * totalQuantity
        });
      }

      brandingTotal += methodTotal;
      
      brandingBreakdown.push({
        brandingCode,
        method: priceData.brandingMethod,
        colours,
        setupFee,
        unitCost,
        total: methodTotal,
        quantityBreak: quantityBreak.quantity
      });
    }

    const grandTotal = productTotal + brandingTotal;

    return {
      lines,
      total: grandTotal,
      productTotal,
      brandingTotal,
      breakdown: brandingBreakdown
    };
  },

  findQuantityBreak(priceData, quantity) {
    if (!Array.isArray(priceData) || priceData.length === 0) {
      return null;
    }

    // Sort by quantity ascending to find the right break
    const sortedBreaks = priceData
      .filter(item => item.ActionType !== 2) // Exclude deleted items
      .sort((a, b) => parseInt(a.quantity || 0) - parseInt(b.quantity || 0));

    // Find the highest quantity break that doesn't exceed our quantity
    let selectedBreak = sortedBreaks[0]; // Default to first break
    
    for (const breakItem of sortedBreaks) {
      const breakQty = parseInt(breakItem.quantity || 0);
      if (quantity >= breakQty) {
        selectedBreak = breakItem;
      } else {
        break; // We've found the right break
      }
    }

    return selectedBreak;
  },

  getColourMultiplier(brandingCode, colours) {
    // Default colour multipliers by branding type
    const multipliers = {
      'SP': colours, // Screen Print: linear multiplier
      'EMB': 1 + (colours - 1) * 0.5, // Embroidery: less impact
      'DIG': 1, // Digital: usually no colour impact
      'DTF': 1, // Direct to Film: usually no colour impact
      'VINYL': colours, // Vinyl: linear multiplier
      'LASER': 1, // Laser: no colour impact
      'PAD': colours // Pad Print: linear multiplier
    };

    // Try to match branding code prefix
    for (const [prefix, multiplier] of Object.entries(multipliers)) {
      if (brandingCode.startsWith(prefix)) {
        return typeof multiplier === 'function' ? multiplier : multiplier;
      }
    }

    // Default: linear multiplier for unknown types
    return colours;
  },

  // Helper method to format currency
  formatCurrency(amount) {
    return `R${parseFloat(amount || 0).toFixed(2)}`;
  },

  // Validate quote input
  validateQuoteInput({ selectedVariants, methods }) {
    const errors = [];

    if (!selectedVariants || !Array.isArray(selectedVariants) || selectedVariants.length === 0) {
      errors.push('At least one variant must be selected');
    }

    if (!methods || !Array.isArray(methods) || methods.length === 0) {
      errors.push('At least one branding method must be selected');
    }

    selectedVariants?.forEach((variant, index) => {
      if (!variant.variantId) {
        errors.push(`Variant ${index + 1}: Missing variant ID`);
      }
      if (!variant.quantity || variant.quantity < 1) {
        errors.push(`Variant ${index + 1}: Quantity must be at least 1`);
      }
      if (typeof variant.price !== 'number' || variant.price < 0) {
        errors.push(`Variant ${index + 1}: Invalid price`);
      }
    });

    methods?.forEach((method, index) => {
      if (!method.brandingCode) {
        errors.push(`Method ${index + 1}: Missing branding code`);
      }
      if (method.colours && (method.colours < 1 || method.colours > 6)) {
        errors.push(`Method ${index + 1}: Colours must be between 1 and 6`);
      }
    });

    return errors;
  }
};

module.exports = quoteCalc;